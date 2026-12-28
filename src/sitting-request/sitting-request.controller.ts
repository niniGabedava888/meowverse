import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { BrowseSittingRequestsDto } from './dto/browse-sitting-requests.dto';
import { CreateSittingRequestDto } from './dto/create-sitting-request.dto';
import { UpdateSittingRequestDto } from './dto/update-sitting-request.dto';
import { SittingRequestBrowseService } from './sitting-request-browse.service';
import { SittingRequestService } from './sitting-request.service';

@Controller('sitting-requests')
export class SittingRequestController {
  constructor(
    private readonly sittingRequestService: SittingRequestService,
    private readonly browseService: SittingRequestBrowseService
  ) {}

  @Post()
  create(@CurrentUser() user: { id: number }, @Body() body: CreateSittingRequestDto) {
    return this.sittingRequestService.create(user.id, body);
  }

  // `mine` and `browse` are declared before `:id`, otherwise they would be read as an id.
  @Get('mine')
  findMine(@CurrentUser() user: { id: number }) {
    return this.sittingRequestService.findMine(user.id);
  }

  /** What sitters see: other people's open requests, without private details. */
  @Get('browse')
  browse(@CurrentUser() user: { id: number }, @Query() query: BrowseSittingRequestsDto) {
    return this.browseService.browse(user.id, query);
  }

  @Get('browse/:id')
  browseOne(@CurrentUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.browseService.findOne(user.id, id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.sittingRequestService.findMineById(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateSittingRequestDto
  ) {
    return this.sittingRequestService.update(user.id, id, body);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.sittingRequestService.cancel(user.id, id);
  }
}
