import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import {
  courseCreationAccess,
  CourseCreationDenialMessage,
  courseCreationMode,
  courseKey,
  MAX_FOUNDER_GROUPS,
  maxGroupsAfterApproval,
  type CourseCreationAccess,
  type CreatorGrantSource,
  type PlanRequestInput,
} from '@colectia/domain';
import type { Prisma } from '../generated/prisma/client.js';
import { Mailer, type MailMessage } from '../mail/mailer.js';
import { moreCoursesReviewedEmail, platformNoticeEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Db = PrismaService | Prisma.TransactionClient;

/**
 * Actor de las acciones de soporte en la bitácora de un curso. No es un usuario: el curso
 * ve «Colectia», nunca el nombre de quien opera la plataforma (decisión de Carlos, M-41).
 */
export const SUPPORT_ACTOR_ID = 'colectia';

/** Correos con acceso de administración de la plataforma (no de un curso). */
export function platformAdmins(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ADMINS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

const creationMode = () => courseCreationMode(process.env.COURSE_CREATION, process.env.NODE_ENV === 'production');
const webUrl = () => process.env.WEB_URL ?? 'http://localhost:3001';

/** Lo que la persona ve de sus propias solicitudes. */
const ownRequestSelect = { id: true, kind: true, status: true, groupId: true, createdAt: true } as const;

@Injectable()
export class PlatformService implements OnModuleInit {
  private readonly logger = new Logger(PlatformService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  onModuleInit() {
    const mode = creationMode();
    this.logger.log(`Creación de cursos: ${mode}`);
    if (process.env.COURSE_CREATION && process.env.COURSE_CREATION !== mode) {
      this.logger.warn(`COURSE_CREATION=${process.env.COURSE_CREATION} no es válido aquí; se usa «${mode}».`);
    }
    if (platformAdmins().size === 0 && mode !== 'unlimited') {
      this.logger.warn('PLATFORM_ADMINS está vacío: nadie recibe las solicitudes ni puede otorgar permisos.');
    }
  }

  isPlatformAdmin(email: string): boolean {
    return platformAdmins().has(email.toLowerCase());
  }

  assertPlatformAdmin(email: string) {
    if (!this.isPlatformAdmin(email)) throw new ForbiddenException('Solo la administración de Colectia puede hacer esto.');
  }

  async creationAccess(user: { id: string; email: string }, db: Db = this.prisma): Promise<CourseCreationAccess> {
    const createdGroups = await db.group.count({ where: { createdById: user.id } });
    const email = user.email.toLowerCase();
    const grant = await db.courseCreatorGrant.findFirst({ where: { email, revokedAt: null } });
    const revoked = !grant && (await db.courseCreatorGrant.count({ where: { email } })) > 0;
    return courseCreationAccess({
      isPlatformAdmin: this.isPlatformAdmin(user.email),
      mode: creationMode(),
      grant: grant && { maxGroups: grant.maxGroups, source: grant.source as CreatorGrantSource },
      revoked,
      createdGroups,
    });
  }

  /** Se llama dentro de la transacción que crea el curso, para que el tope no se cruce. */
  async assertCanCreateGroup(user: { id: string; email: string }, db: Db) {
    const access = await this.creationAccess(user, db);
    if (!access.allowed) throw new ForbiddenException(CourseCreationDenialMessage[access.reason!]);
  }

  /** Permisos vigentes con nombre, cursos creados y último ingreso de cada cuenta (M-37). */
  async listGrants() {
    const grants = await this.prisma.courseCreatorGrant.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' } });
    const users = await this.prisma.user.findMany({
      where: { email: { in: grants.map((g) => g.email) } },
      select: {
        id: true,
        email: true,
        name: true,
        sessions: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    const counts = await this.prisma.group.groupBy({ by: ['createdById'], where: { createdById: { in: users.map((u) => u.id) } }, _count: true });
    const used = new Map(counts.map((c) => [c.createdById, c._count]));
    const byEmail = new Map(users.map((u) => [u.email, u]));
    return grants.map((g) => {
      const u = byEmail.get(g.email);
      return { ...g, name: u?.name ?? null, used: u ? (used.get(u.id) ?? 0) : 0, lastAccess: u?.sessions[0]?.createdAt ?? null };
    });
  }

  async grant(by: { id: string; email: string }, input: { email: string; maxGroups: number | null; note?: string }) {
    const { grant, answered } = await this.prisma.serializable(async (tx) => {
      const existing = await tx.courseCreatorGrant.findFirst({ where: { email: input.email, revokedAt: null } });
      if (existing) throw new ConflictException('Ese correo ya tiene permiso. Revócalo primero para cambiar el tope.');
      const grant = await tx.courseCreatorGrant.create({
        data: { email: input.email, maxGroups: input.maxGroups, note: input.note, source: 'manual', grantedById: by.id },
      });
      // Habilitar a mano también responde lo que esa persona tenía pedido.
      const { count } = await tx.planRequest.updateMany({
        where: { kind: 'MORE_COURSES', status: 'PENDING', user: { email: input.email } },
        data: { status: 'APPROVED', reviewedAt: new Date(), reviewedById: by.id },
      });
      return { grant, answered: count > 0 };
    });
    await this.record(by.email, 'creator.grant', { data: { email: input.email, maxGroups: input.maxGroups } });
    if (answered) await this.sendReview(input.email, true);
    return grant;
  }

  ownRequests(userId: string) {
    return this.prisma.planRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50, select: ownRequestSelect });
  }

  /** Una persona pide crear otro curso o contratar el plan de pago. Una por revisar de cada cosa a la vez. */
  async createRequest(user: { id: string; email: string }, input: PlanRequestInput) {
    const groupId = input.kind === 'PAID_PLAN' ? input.groupId : null;
    const { created, course } = await this.prisma.serializable(async (tx) => {
      let course: string | null = null;
      if (groupId) {
        const group = await tx.group.findFirst({
          where: { id: groupId, memberships: { some: { userId: user.id, role: 'ADMIN', status: 'ACTIVE' } } },
          select: { name: true, founder: true, school: { select: { name: true } } },
        });
        if (!group) throw new ForbiddenException('Solo la administración del curso puede pedir el plan de pago.');
        if (group.founder) throw new ConflictException('Este curso es fundador: usa Colectia gratis siempre.');
        course = `${group.name} · ${group.school.name}`;
      } else if ((await this.creationAccess(user, tx)).allowed) {
        throw new ConflictException('Tu cuenta ya puede crear un curso. Recarga la página.');
      }
      const pending = await tx.planRequest.findFirst({ where: { kind: input.kind, status: 'PENDING', ...(groupId ? { groupId } : { userId: user.id }) } });
      if (pending) throw new ConflictException(groupId ? 'Ya hay una solicitud en revisión para este curso.' : 'Ya tienes una solicitud en revisión.');
      const created = await tx.planRequest.create({ data: { kind: input.kind, userId: user.id, groupId, message: input.message || null }, select: ownRequestSelect });
      return { created, course };
    });
    // Si el correo falla, la solicitud igual queda en la lista de la administración.
    await this.notifyAdmins(
      course
        ? { title: 'Solicitud de plan de pago', detail: `La administración de ${course} quiere contratar el plan de pago.`, path: '/plataforma/solicitudes' }
        : { title: 'Solicitud para crear un curso', detail: 'Una persona pide que la habilites para crear un curso.', path: '/plataforma/solicitudes' },
    );
    return created;
  }

  /** Por revisar primero, de la más antigua a la más nueva; después las últimas respondidas. */
  async listRequests() {
    const select = {
      id: true,
      kind: true,
      message: true,
      status: true,
      createdAt: true,
      reviewedAt: true,
      group: { select: { id: true, name: true, trialEndsAt: true, school: { select: { name: true } } } },
      user: { select: { email: true, name: true } },
    } as const;
    const [pending, reviewed] = await Promise.all([
      this.prisma.planRequest.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, select }),
      this.prisma.planRequest.findMany({ where: { status: { not: 'PENDING' } }, orderBy: { reviewedAt: 'desc' }, take: 100, select }),
    ]);
    return [...pending, ...reviewed].map(({ group, ...r }) => ({
      ...r,
      group: group && { id: group.id, name: group.name, school: group.school.name, trialEndsAt: group.trialEndsAt },
    }));
  }

  /**
   * Aprobar «crear un curso» sube el tope en uno y avisa por correo; rechazar también avisa.
   * El plan de pago se conversa por correo con la persona: aquí solo se marca como atendido.
   */
  async reviewRequest(by: { id: string; email: string }, id: string, decision: 'APPROVE' | 'REJECT') {
    const approved = decision === 'APPROVE';
    const { request, maxGroups } = await this.prisma.serializable(async (tx) => {
      const request = await tx.planRequest.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
      if (!request) throw new NotFoundException('Solicitud no encontrada.');
      if (request.status !== 'PENDING') throw new ConflictException('Esa solicitud ya fue respondida. Recarga la página.');
      await tx.planRequest.update({ where: { id }, data: { status: approved ? 'APPROVED' : 'REJECTED', reviewedAt: new Date(), reviewedById: by.id } });
      if (!approved || request.kind === 'PAID_PLAN') return { request, maxGroups: undefined };

      const email = request.user.email.toLowerCase();
      const created = await tx.group.count({ where: { createdById: request.userId } });
      const existing = await tx.courseCreatorGrant.findFirst({ where: { email, revokedAt: null } });
      const maxGroups = maxGroupsAfterApproval(existing?.maxGroups, created);
      if (existing) await tx.courseCreatorGrant.update({ where: { id: existing.id }, data: { maxGroups } });
      else await tx.courseCreatorGrant.create({ data: { email, maxGroups, note: request.message?.slice(0, 200), source: 'manual', grantedById: by.id } });
      return { request, maxGroups };
    });
    const { email } = request.user;
    await this.record(by.email, approved ? 'request.approve' : 'request.reject', {
      groupId: request.groupId ?? undefined,
      data: { requestId: id, kind: request.kind, email, ...(maxGroups !== undefined && { maxGroups }) },
    });
    return { emailSent: request.kind === 'PAID_PLAN' ? null : await this.sendReview(email, approved) };
  }

  /** Curso fundador: no vence nunca (M-33). */
  async setFounder(by: { email: string }, groupId: string, founder: boolean) {
    await this.prisma.serializable(async (tx) => {
      const group = await tx.group.findUnique({ where: { id: groupId }, select: { founder: true } });
      if (!group) throw new NotFoundException('Curso no encontrado.');
      if (founder && !group.founder && (await tx.group.count({ where: { founder: true } })) >= MAX_FOUNDER_GROUPS) {
        throw new ConflictException(`Ya hay ${MAX_FOUNDER_GROUPS} cursos fundadores. Quita la marca a uno antes de agregar otro.`);
      }
      await tx.group.update({ where: { id: groupId }, data: { founder } });
    });
    await this.record(by.email, founder ? 'group.founder' : 'group.founder.remove', { groupId });
  }

  /** Aviso de cada curso creado: ya nadie lo aprueba antes, así que la revisión es después. */
  async notifyCourseCreated(user: { email: string }, course: { groupName: string; schoolName: string }) {
    if (this.isPlatformAdmin(user.email)) return;
    await this.notifyAdmins({
      title: 'Se creó un curso en Colectia',
      detail: `Se creó ${course.groupName} · ${course.schoolName}, con prueba gratis. Revisa quién lo creó.`,
      path: '/plataforma/cursos',
    });
  }

  private async notifyAdmins(input: { title: string; detail: string; path: string }) {
    const link = `${webUrl()}${input.path}`;
    await Promise.all([...platformAdmins()].map((to) => this.trySend(platformNoticeEmail(to, { title: input.title, detail: input.detail, link }))));
  }

  private sendReview(to: string, approved: boolean) {
    return this.trySend(moreCoursesReviewedEmail(to, { approved, link: `${webUrl()}/cursos` }));
  }

  /** Un correo que falla no deshace lo que ya se guardó. */
  private async trySend(message: MailMessage): Promise<boolean> {
    try {
      await this.mailer.send(message);
      return true;
    } catch (e) {
      this.logger.error(`Correo no enviado («${message.subject}»): ${(e as Error).message}`);
      return false;
    }
  }

  async revoke(by: { email: string }, id: string) {
    const grant = await this.prisma.courseCreatorGrant.findFirst({ where: { id, revokedAt: null } });
    if (!grant) throw new NotFoundException('Permiso no encontrado.');
    await this.prisma.courseCreatorGrant.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.record(by.email, 'creator.revoke', { data: { email: grant.email } });
  }

  record(actorEmail: string, action: string, extra: { groupId?: string; reason?: string; data?: Prisma.InputJsonValue } = {}) {
    return this.prisma.platformAuditLog.create({ data: { actorEmail, action, ...extra } });
  }

  /**
   * Todos los cursos con datos de operación, para soporte. Nunca montos, movimientos,
   * saldos ni nombres de familias: solo conteos y quién administra.
   */
  async listGroups() {
    const groups = await this.prisma.group.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        createdAt: true,
        createdById: true,
        trialEndsAt: true,
        founder: true,
        school: { select: { name: true, commune: true } },
        periods: { select: { year: true, status: true }, orderBy: { year: 'desc' }, take: 1 },
        memberships: { where: { status: 'ACTIVE' }, select: { role: true, user: { select: { id: true, email: true, name: true } } } },
        _count: { select: { families: { where: { active: true } } } },
      },
    });
    const creatorIds = [...new Set(groups.map((g) => g.createdById).filter((id): id is string => !!id))];
    const creators = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: creatorIds }, deletedAt: null }, select: { id: true, email: true, name: true } })).map((u) => [u.id, u]),
    );
    const repeated = new Map<string, number>();
    for (const g of groups) repeated.set(courseKey(g.school.name, g.name), (repeated.get(courseKey(g.school.name, g.name)) ?? 0) + 1);
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      school: g.school.name,
      commune: g.school.commune,
      createdAt: g.createdAt,
      creator: g.createdById ? (creators.get(g.createdById) ?? null) : null,
      admins: g.memberships.filter((m) => m.role === 'ADMIN').map((m) => ({ email: m.user.email, name: m.user.name })),
      members: new Set(g.memberships.map((m) => m.user.id)).size,
      families: g._count.families,
      period: g.periods[0] ?? null,
      trialEndsAt: g.trialEndsAt,
      founder: g.founder,
      // Mismo colegio y curso: puede ser una prueba repetida o dos personas que crearon el mismo curso.
      repeated: repeated.get(courseKey(g.school.name, g.name))! > 1,
    }));
  }
}
