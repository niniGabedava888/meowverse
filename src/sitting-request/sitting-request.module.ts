import { Module } from '@nestjs/common';
import { SittingRequestController } from './sitting-request.controller';
import { SittingRequestService } from './sitting-request.service';

@Module({
  controllers: [SittingRequestController],
  providers: [SittingRequestService],
})
export class SittingRequestModule {}
