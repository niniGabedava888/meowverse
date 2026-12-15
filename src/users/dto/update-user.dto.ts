import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from 'src/common/decorators/trim.decorator';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  @Trim()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  @Trim()
  surname?: string;

  /** Key returned by POST /uploads/presign (purpose AVATAR). Send null to remove the avatar. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  profilePhotoKey?: string | null;
}
