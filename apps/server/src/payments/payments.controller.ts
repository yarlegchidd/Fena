import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { PaymentOperationDto, SimulatePaymentDto } from './payment.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('orders/:orderId')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('payments')
  @HttpCode(200)
  pay(@Param('orderId') orderId: string, @Body() input: SimulatePaymentDto) {
    return this.payments.pay(orderId, input);
  }

  @Post('refunds')
  @HttpCode(200)
  refund(
    @Param('orderId') orderId: string,
    @Body() input: PaymentOperationDto,
  ) {
    return this.payments.refund(orderId, input);
  }
}
