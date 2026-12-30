import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { SitterGuard } from 'src/common/guards/sitter.guard';
import { ApplicationService } from './application.service';
import { AcceptApplicationDto } from './dto/accept-application.dto';
import { CreateApplicationDto } from './dto/create-application.dto';
import { CreateOfferDto } from './dto/create-offer.dto';

type AuthUser = { id: number };

@Controller()
export class ApplicationController {
  constructor(private readonly applicationService: ApplicationService) {}

  /** A sitter applies. Needs an active sitter profile. */
  @Post('sitting-requests/:requestId/applications')
  @UseGuards(SitterGuard)
  apply(
    @CurrentUser() user: AuthUser,
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body() body: CreateApplicationDto
  ) {
    return this.applicationService.apply(user.id, requestId, body);
  }

  /** The owner's inbox for one of their requests. */
  @Get('sitting-requests/:requestId/applications')
  forRequest(@CurrentUser() user: AuthUser, @Param('requestId', ParseIntPipe) requestId: number) {
    return this.applicationService.findForRequest(user.id, requestId);
  }

  // `mine` is declared before `:id`, otherwise it would be read as an id.
  @Get('applications/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.applicationService.findMine(user.id);
  }

  @Get('applications/:id')
  findOne(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.applicationService.findOne(user.id, id);
  }

  @Get('applications/:id/care-details')
  careDetails(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.applicationService.findCareDetails(user.id, id);
  }

  @Post('applications/:id/offers')
  counter(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CreateOfferDto
  ) {
    return this.applicationService.counter(user.id, id, body);
  }

  @Post('applications/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AcceptApplicationDto
  ) {
    return this.applicationService.accept(user.id, id, body);
  }

  @Post('applications/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.applicationService.reject(user.id, id);
  }

  @Post('applications/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  withdraw(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.applicationService.withdraw(user.id, id);
  }
}
