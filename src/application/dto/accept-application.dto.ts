import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class AcceptApplicationDto {
  /**
   * The offer the user is looking at when they press "accept". If a newer one has arrived since,
   * the server refuses instead of silently accepting terms the user never saw.
   */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  offerId: number;
}
