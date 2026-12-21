import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from 'src/common/decorators/trim.decorator';

export class LoginRequestDto {
  @IsNotEmpty()
  @IsEmail()
  @NormalizeEmail()
  email: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @MaxLength(32)
  password: string;
}
