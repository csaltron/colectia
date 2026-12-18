-- Quién creó cada curso (M-18). Se completa desde la bitácora para los cursos existentes.
ALTER TABLE "Group" ADD COLUMN "createdById" TEXT;
CREATE INDEX "Group_createdById_idx" ON "Group"("createdById");
UPDATE "Group" g SET "createdById" = a."actorId"
FROM "AuditLog" a
WHERE a."action" = 'group.create' AND a."entityId" = g."id" AND g."createdById" IS NULL;

-- CreateTable
CREATE TABLE "CourseCreatorGrant" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "maxGroups" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "note" TEXT,
    "grantedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "CourseCreatorGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseCreatorGrant_email_revokedAt_idx" ON "CourseCreatorGrant"("email", "revokedAt");

