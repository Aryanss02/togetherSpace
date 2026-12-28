-- CreateTable
CREATE TABLE "GameMatch" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "xPlayerId" TEXT NOT NULL,
    "oPlayerId" TEXT NOT NULL,
    "winnerId" TEXT,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamePlayerStat" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "totalMatches" INTEGER NOT NULL DEFAULT 0,
    "winRate" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "GamePlayerStat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GameMatch_roomId_completedAt_idx" ON "GameMatch"("roomId", "completedAt");
CREATE UNIQUE INDEX "GamePlayerStat_roomId_userId_key" ON "GamePlayerStat"("roomId", "userId");
CREATE INDEX "GamePlayerStat_roomId_wins_winRate_idx" ON "GamePlayerStat"("roomId", "wins", "winRate");

-- AddForeignKey
ALTER TABLE "GameMatch" ADD CONSTRAINT "GameMatch_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GameMatch" ADD CONSTRAINT "GameMatch_xPlayerId_fkey" FOREIGN KEY ("xPlayerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GameMatch" ADD CONSTRAINT "GameMatch_oPlayerId_fkey" FOREIGN KEY ("oPlayerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GamePlayerStat" ADD CONSTRAINT "GamePlayerStat_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GamePlayerStat" ADD CONSTRAINT "GamePlayerStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
