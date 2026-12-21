import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { CreateSittingRequestDto } from './dto/create-sitting-request.dto';
import { SittingRequestService } from './sitting-request.service';

@Controller('sitting-requests')
export class SittingRequestController {
  constructor(private readonly sittingRequestService: SittingRequestService) {}

  @Post()
  create(@CurrentUser() user: { id: number }, @Body() body: CreateSittingRequestDto) {
    return this.sittingRequestService.create(user.id, body);
  }

  // Declared before `:id`, otherwise "mine" would be read as an id.
  @Get('mine')
  findMine(@CurrentUser() user: { id: number }) {
    return this.sittingRequestService.findMine(user.id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.sittingRequestService.findMineById(user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.sittingRequestService.cancel(user.id, id);
  }
}
