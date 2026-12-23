/** Berkas verifikasi di penyimpanan objek: selalu privat, hanya dibaca server untuk admin platform. */
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSpacesClient, getSpacesConfig } from "@/lib/spaces";

export async function putDocument(key: string, bytes: Uint8Array, mime: string): Promise<void> {
  const cfg = getSpacesConfig();
  const aclOn = process.env.SPACES_USE_OBJECT_ACL !== "false";
  await getSpacesClient().send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: bytes,
      ContentType: mime,
      ContentLength: bytes.length,
      CacheControl: "private, no-store",
      ...(aclOn ? { ACL: "private" as const } : {}),
    }),
  );
}

export async function getDocument(key: string): Promise<Uint8Array> {
  const cfg = getSpacesConfig();
  const res = await getSpacesClient().send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
  if (!res.Body) throw new Error("Berkas kosong");
  return res.Body.transformToByteArray();
}
