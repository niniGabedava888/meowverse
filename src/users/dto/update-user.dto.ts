import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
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

  /** Digits with optional +, spaces, brackets or dashes. Send null to remove it. */
  @IsOptional()
  @Matches(/^\+?(?:[ ()-]*\d){6,15}[ ()-]*$/, { message: 'phone must be a valid phone number' })
  @MaxLength(32)
  @Trim()
  phone?: string | null;

  /** Key returned by POST /uploads/presign (purpose AVATAR). Send null to remove the avatar. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  profilePhotoKey?: string | null;
}
