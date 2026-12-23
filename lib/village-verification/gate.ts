/** Penegakan verifikasi desa di server. */
import { NextResponse } from "next/server";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  UNVERIFIED_RESIDENT_LIMIT,
  VERIFICATION_PATH,
  VILLAGE_UNVERIFIED_CODE,
  isVillageVerified,
  unverifiedMessage,
} from "./status";

/** `null` = lolos; selain itu respons 403 siap dikembalikan. */
export function gateVerifiedVillage(village: { verificationStatus?: string | null } | null | undefined, feature: string): NextResponse | null {
  if (isVillageVerified(village)) return null;
  return NextResponse.json(
    { error: unverifiedMessage(feature), code: VILLAGE_UNVERIFIED_CODE, verificationUrl: VERIFICATION_PATH },
    { status: 403 },
  );
}

/**
 * Pesan galat bila menambah `adding` warga melampaui batas mode coba; `null` bila boleh. Dipanggil di SEMUA jalur yang
 * membuat baris warga (tambah, keluarga baru, mutasi lahir/datang, pulihkan arsip).
 */
export async function residentCapacityError(
  db: PrismaClient | Prisma.TransactionClient,
  villageId: number,
  adding = 1,
): Promise<string | null> {
  const village = await db.village.findUnique({ where: { id: villageId }, select: { verificationStatus: true } });
  if (isVillageVerified(village)) return null;
  const current = await db.resident.count({ where: { villageId } });
  if (current + adding <= UNVERIFIED_RESIDENT_LIMIT) return null;
  return `Mode coba dibatasi ${UNVERIFIED_RESIDENT_LIMIT} data warga (sudah ${current}). Ajukan verifikasi di halaman Verifikasi Desa untuk melanjutkan.`;
}
