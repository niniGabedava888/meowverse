import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Sex } from 'generated/prisma/enums';
import { Trim } from 'src/common/decorators/trim.decorator';

export class CreateCatDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  @Trim()
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Trim()
  breed?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsEnum(Sex)
  sex?: Sex;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Trim()
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  feedingInstructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  medication?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Trim()
  vetName?: string;

  @IsOptional()
  @Matches(/^\+?[0-9 ()-]{6,20}$/, { message: 'vetPhone must be a valid phone number' })
  @Trim()
  vetPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Trim()
  temperament?: string;

  /** Key returned by POST /uploads/presign (purpose CAT_PHOTO). Send null on update to remove the photo. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  photoKey?: string | null;
}
