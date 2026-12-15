import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';

export enum UploadPurpose {
  CAT_PHOTO = 'CAT_PHOTO',
  AVATAR = 'AVATAR',
}

/** S3 folder per purpose. Keys are `<folder>/<userId>/<uuid>.<ext>` so ownership is checkable. */
const FOLDERS: Record<UploadPurpose, string> = {
  [UploadPurpose.CAT_PHOTO]: 'cat-photos',
  [UploadPurpose.AVATAR]: 'avatars',
};

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const ALLOWED_IMAGE_TYPES = Object.keys(EXTENSIONS);

const UPLOAD_URL_TTL_SECONDS = 5 * 60;
const DOWNLOAD_URL_TTL_SECONDS = 60 * 60;

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket?: string;
  private readonly client?: S3Client;

  constructor(config: ConfigService) {
    this.bucket = config.get<string>('S3_BUCKET');
    if (!this.bucket) return;

    const accessKeyId = config.get<string>('S3_ACCESS_KEY_ID');
    const secretAccessKey = config.get<string>('S3_SECRET_ACCESS_KEY');

    this.client = new S3Client({
      region: config.get<string>('S3_REGION'),
      endpoint: config.get<string>('S3_ENDPOINT') || undefined,
      forcePathStyle: config.get<boolean>('S3_FORCE_PATH_STYLE'),
      // Without explicit keys the AWS default credential chain (env, IAM role, ...) is used.
      ...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
    });
  }

  async createUploadUrl(userId: number, purpose: UploadPurpose, contentType: string) {
    const { client, bucket } = this.requireConfigured();

    const extension = EXTENSIONS[contentType];
    if (!extension) {
      throw new BadRequestException(
        `Unsupported content type. Allowed: ${ALLOWED_IMAGE_TYPES.join(', ')}`
      );
    }

    const key = `${FOLDERS[purpose]}/${userId}/${randomUUID()}.${extension}`;
    const uploadUrl = await getSignedUrl(
      client,
      // ContentType is part of the signature: the client must PUT with exactly this header.
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS }
    );

    return { key, uploadUrl, expiresIn: UPLOAD_URL_TTL_SECONDS };
  }

  /** Short-lived signed GET URL for a stored object, or null when there is no object. */
  async getDownloadUrl(key: string | null | undefined): Promise<string | null> {
    if (!key) return null;
    const { client, bucket } = this.requireConfigured();

    return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), {
      expiresIn: DOWNLOAD_URL_TTL_SECONDS,
    });
  }

  /**
   * Best-effort delete (e.g. a replaced photo). Never throws: an orphaned object is
   * cheap, but failing a user's request over cleanup is not worth it.
   */
  async deleteObject(key: string | null | undefined): Promise<void> {
    if (!key || !this.client) return;
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      this.logger.warn(`Could not delete object ${key}: ${String(error)}`);
    }
  }

  /** Ensures a client-supplied key was issued for this user and purpose (blocks using someone else's key). */
  assertKeyOwnedBy(key: string, purpose: UploadPurpose, userId: number) {
    if (!key.startsWith(`${FOLDERS[purpose]}/${userId}/`)) {
      throw new BadRequestException('Invalid file key');
    }
  }

  private requireConfigured() {
    if (!this.client || !this.bucket) {
      throw new ServiceUnavailableException('File storage is not configured');
    }
    return { client: this.client, bucket: this.bucket };
  }
}
