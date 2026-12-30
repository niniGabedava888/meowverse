import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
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
import { TimeWindow } from 'generated/prisma/enums';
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

  /** Private: only shown to the accepted sitter. Required: a sitter cannot visit without it. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Trim()
  address: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Trim()
  notes?: string;

  /**
   * Where the cat lives, from the browser's "use my location" button or a map pin. Private, like
   * the address. Send both or neither. (The JSON body already carries real numbers, so there is
   * no `@Type` here: a string like "41.7" is rejected instead of silently converted.)
   */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-180)
  @Max(180)
  longitude?: number;

  /** When in the day visits are wanted. Leave out for "flexible". */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(3)
  @IsEnum(TimeWindow, { each: true })
  timeWindows?: TimeWindow[];
}
