import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { StorageService } from 'src/core/storage/storage.service';
import { CreateUploadUrlDto } from './dto/create-upload-url.dto';

@ApiTags('uploads')
@ApiBearerAuth()
@Controller('uploads')
export class UploadsController {
  constructor(private readonly storageService: StorageService) {}

  /** Step 1 of an upload: get a presigned PUT URL. The client PUTs the file there, then sends `key` to the owning endpoint. */
  @Post('presign')
  presign(@CurrentUser() user: { id: number }, @Body() body: CreateUploadUrlDto) {
    return this.storageService.createUploadUrl(user.id, body.purpose, body.contentType);
  }
}
