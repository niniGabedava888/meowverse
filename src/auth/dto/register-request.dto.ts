import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail, Trim } from 'src/common/decorators/trim.decorator';

export class RegisterRequestDto {
  @IsEmail()
  @IsNotEmpty()
  @NormalizeEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  @Trim()
  name: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(32)
  @Trim()
  surname: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @MaxLength(32)
  password: string;
}
