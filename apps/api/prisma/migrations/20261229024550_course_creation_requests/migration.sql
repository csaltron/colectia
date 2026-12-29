-- CreateEnum
CREATE TYPE "CourseRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "CourseCreationRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "schoolName" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "phone" TEXT,
    "status" "CourseRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,

    CONSTRAINT "CourseCreationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseCreationRequest_userId_status_idx" ON "CourseCreationRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "CourseCreationRequest_status_createdAt_idx" ON "CourseCreationRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "CourseCreationRequest" ADD CONSTRAINT "CourseCreationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
