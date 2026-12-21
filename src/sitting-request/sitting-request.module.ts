import { Module } from '@nestjs/common';
import { SittingRequestBrowseService } from './sitting-request-browse.service';
import { SittingRequestController } from './sitting-request.controller';
import { SittingRequestService } from './sitting-request.service';

@Module({
  controllers: [SittingRequestController],
  providers: [SittingRequestService, SittingRequestBrowseService],
})
export class SittingRequestModule {}
