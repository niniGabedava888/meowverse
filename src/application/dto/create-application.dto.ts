import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Trim } from 'src/common/decorators/trim.decorator';

/**
 * The sitter's first offer. Price and visits are optional: leave them out to accept the owner's
 * terms as they are, send them to propose different ones right away.
 */
export class CreateApplicationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  message?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10000)
  pricePerDay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  visitsPerDay?: number;
}
