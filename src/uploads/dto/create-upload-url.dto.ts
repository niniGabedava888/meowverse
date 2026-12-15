import { IsEnum, IsIn } from 'class-validator';
import { ALLOWED_IMAGE_TYPES, UploadPurpose } from 'src/core/storage/storage.service';

export class CreateUploadUrlDto {
  @IsEnum(UploadPurpose)
  purpose: UploadPurpose;

  @IsIn(ALLOWED_IMAGE_TYPES)
  contentType: string;
}
