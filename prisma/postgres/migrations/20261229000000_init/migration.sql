-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "usernameKey" TEXT NOT NULL,
    "passwordHash" TEXT,
    "isHouse" BOOLEAN NOT NULL DEFAULT false,
    "selectedCar" TEXT NOT NULL DEFAULT 'malabar',
    "races" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "podiums" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GarageCar" (
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "livery" INTEGER NOT NULL DEFAULT 0,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GarageCar_pkey" PRIMARY KEY ("userId","carId")
);

-- CreateTable
CREATE TABLE "LapRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "lapMs" INTEGER NOT NULL,
    "sector1Ms" INTEGER NOT NULL,
    "sector2Ms" INTEGER NOT NULL,
    "sector3Ms" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LapRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Race" (
    "id" TEXT NOT NULL,
    "roomCode" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "laps" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Race_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RaceResult" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "totalMs" INTEGER,
    "bestLapMs" INTEGER,
    "dnf" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RaceResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveRoom" (
    "code" TEXT NOT NULL,
    "owner" TEXT,
    "beat" TIMESTAMPTZ(3) NOT NULL,
    "isPublic" BOOLEAN NOT NULL,
    "joinable" BOOLEAN NOT NULL DEFAULT false,
    "players" INTEGER NOT NULL DEFAULT 0,
    "state" JSONB,

    CONSTRAINT "LiveRoom_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_usernameKey_key" ON "User"("usernameKey");

-- CreateIndex
CREATE INDEX "User_wins_idx" ON "User"("wins");

-- CreateIndex
CREATE INDEX "LapRecord_trackId_lapMs_idx" ON "LapRecord"("trackId", "lapMs");

-- CreateIndex
CREATE INDEX "LapRecord_userId_trackId_lapMs_idx" ON "LapRecord"("userId", "trackId", "lapMs");

-- CreateIndex
CREATE INDEX "RaceResult_userId_idx" ON "RaceResult"("userId");

-- CreateIndex
CREATE INDEX "RaceResult_raceId_idx" ON "RaceResult"("raceId");

-- AddForeignKey
ALTER TABLE "GarageCar" ADD CONSTRAINT "GarageCar_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LapRecord" ADD CONSTRAINT "LapRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceResult" ADD CONSTRAINT "RaceResult_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceResult" ADD CONSTRAINT "RaceResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

