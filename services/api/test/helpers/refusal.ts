import { HttpException } from '@nestjs/common';

/**
 * What a caller is told about a refusal: its status and message. Comparing
 * two refusals with it shows whether a caller can tell them apart.
 */
export async function refusal(run: () => Promise<unknown>): Promise<{
  status: number;
  message: string;
}> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    return { status: error.getStatus(), message: error.message };
  }
  throw new Error('Expected the call to be refused');
}
