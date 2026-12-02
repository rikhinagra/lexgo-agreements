-- Codes emailed to the client before signing. Only a hash of each code is stored.
CREATE TABLE "SignCode" (
    "id" TEXT NOT NULL,
    "mouId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ,
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignCode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SignCode_mouId_createdAt_idx" ON "SignCode"("mouId", "createdAt");

ALTER TABLE "SignCode" ADD CONSTRAINT "SignCode_mouId_fkey" FOREIGN KEY ("mouId") REFERENCES "Mou"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
