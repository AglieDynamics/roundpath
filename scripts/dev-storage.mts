/**
 * Creates the storage bucket and sets the CORS rules the browser needs: direct uploads
 * (PUT) and the deck viewer (GET) from the app's origin. Run: pnpm dev:storage
 * Production buckets (S3 or R2) need the same CORS rules, with APP_URL as the origin.
 */
import { CreateBucketCommand, HeadBucketCommand, PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const bucket = process.env.S3_BUCKET;
const appUrl = process.env.APP_URL;
if (!bucket || !appUrl) throw new Error("S3_BUCKET and APP_URL must be set");

const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION ?? "eu-central-1",
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  },
});

try {
  await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  console.log(`Bucket ${bucket} exists.`);
} catch {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  console.log(`Created bucket ${bucket}.`);
}

await s3.send(
  new PutBucketCorsCommand({
    Bucket: bucket,
    CORSConfiguration: {
      CORSRules: [
        {
          AllowedOrigins: [new URL(appUrl).origin],
          AllowedMethods: ["GET", "PUT", "HEAD"],
          AllowedHeaders: ["*"],
          ExposeHeaders: ["ETag", "Content-Length"],
          MaxAgeSeconds: 3000,
        },
      ],
    },
  }),
);
console.log(`CORS set for ${new URL(appUrl).origin}.`);
