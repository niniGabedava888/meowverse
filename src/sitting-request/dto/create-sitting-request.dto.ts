import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from 'src/common/decorators/trim.decorator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateSittingRequestDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  catId: number;

  /** Whole day, `YYYY-MM-DD`. The service also checks it is a real calendar day. */
  @Matches(DATE_ONLY, { message: 'startDate must be a date in the format YYYY-MM-DD' })
  startDate: string;

  @Matches(DATE_ONLY, { message: 'endDate must be a date in the format YYYY-MM-DD' })
  endDate: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  visitsPerDay: number;

  /** What the owner offers per day, in GEL. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10000)
  pricePerDay: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Trim()
  city: string;

  /** Private: only shown to the accepted sitter later on. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Trim()
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  notes?: string;
}
