import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Trim } from 'src/common/decorators/trim.decorator';

/** A counter-offer always states the full terms, so there is never doubt about what is on the table. */
export class CreateOfferDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10000)
  pricePerDay: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  visitsPerDay: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  message?: string;
}
