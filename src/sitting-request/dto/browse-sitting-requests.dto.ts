import { Type } from 'class-transformer';
import {
  IsInt,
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

/** Query string of GET /sitting-requests/browse. Every filter is optional. */
export class BrowseSittingRequestsDto {
  /** Part of a city name, any capitalisation. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Trim()
  city?: string;

  /** Only requests that need a sitter on at least one day of `from`..`to`. */
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'from must be a date in the format YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE_ONLY, { message: 'to must be a date in the format YYYY-MM-DD' })
  to?: string;

  /** Offers of at least this many GEL per day. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 12;
}
