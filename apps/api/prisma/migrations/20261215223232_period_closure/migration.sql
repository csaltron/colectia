-- CreateEnum
CREATE TYPE "SurplusDestination" AS ENUM ('REFUND_FAMILIES', 'CARRY_OVER', 'COMMON_FUND', 'CLOSING_ACTIVITY');

-- CreateTable
CREATE TABLE "PeriodClosure" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "finalBalance" INTEGER NOT NULL,
    "closedById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeriodClosure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurplusAllocation" (
    "id" TEXT NOT NULL,
    "closureId" TEXT NOT NULL,
    "destination" "SurplusDestination" NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "SurplusAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PeriodClosure_periodId_key" ON "PeriodClosure"("periodId");

-- AddForeignKey
ALTER TABLE "PeriodClosure" ADD CONSTRAINT "PeriodClosure_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurplusAllocation" ADD CONSTRAINT "SurplusAllocation_closureId_fkey" FOREIGN KEY ("closureId") REFERENCES "PeriodClosure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
