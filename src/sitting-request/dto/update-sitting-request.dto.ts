import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateSittingRequestDto } from './create-sitting-request.dto';

/**
 * Every field of the create DTO becomes optional (PATCH = send only what changes), except the
 * cat: a request is about one cat for its whole life. To change the cat, cancel and create anew.
 * `catId` in a PATCH body is simply dropped by the global ValidationPipe (`whitelist: true`).
 */
export class UpdateSittingRequestDto extends PartialType(
  OmitType(CreateSittingRequestDto, ['catId'] as const)
) {}
