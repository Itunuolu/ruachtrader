import { ChartProviderError, GeminiChartScanner } from '../src/chart-analysis/gemini-chart-scanner';

function providerResponse(result: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify({
      responseId: 'resp_test_safe',
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: JSON.stringify(result) }] },
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

const validResult = {
  isForexChart: true,
  instrument: 'EUR/USD',
  timeframe: 'H1',
  signal: 'WAIT',
  confidence: 54,
  summary: 'Price is consolidating between visible support and resistance.',
  patterns: [
    {
      name: 'Range consolidation',
      direction: 'NEUTRAL',
      evidence: 'Repeated reactions are visible at both sides of the range.',
    },
  ],
  supportLevels: ['1.0800'],
  resistanceLevels: ['1.0860'],
  invalidation: 'A decisive close outside the visible range.',
  riskNotes: ['A screenshot cannot show live spread or execution conditions.'],
  limitations: ['Only the visible chart window was analyzed.'],
};

describe('GeminiChartScanner', () => {
  const originalKey = process.env['GEMINI_API_KEY'];
  const originalModel = process.env['GEMINI_CHART_MODEL'];

  beforeEach(() => {
    process.env['GEMINI_API_KEY'] = 'test-only-gemini-key-never-used-outside-mock';
    process.env['GEMINI_CHART_MODEL'] = 'gemini-2.5-flash';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalKey === undefined) delete process.env['GEMINI_API_KEY'];
    else process.env['GEMINI_API_KEY'] = originalKey;
    if (originalModel === undefined) delete process.env['GEMINI_CHART_MODEL'];
    else process.env['GEMINI_CHART_MODEL'] = originalModel;
  });

  it('sends a private base64 image with response storage disabled and parses strict output', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(providerResponse(validResult));

    const output = await new GeminiChartScanner().scan(
      Buffer.from('private-image-bytes'),
      'image/png',
    );

    expect(output).toMatchObject({
      model: 'gemini-2.5-flash',
      providerResponseId: 'resp_test_safe',
      result: { signal: 'WAIT', confidence: 54 },
    });
    const request = fetchMock.mock.calls[0]?.[1];
    const body = JSON.parse(request?.body as string) as Record<string, unknown>;
    expect(body['store']).toBe(false);
    expect(body['generationConfig']).toEqual(
      expect.objectContaining({
        responseMimeType: 'application/json',
        responseJsonSchema: expect.objectContaining({
          type: 'object',
          additionalProperties: false,
        }),
      }),
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect(request?.headers).toEqual(
      expect.objectContaining({ 'x-goog-api-key': expect.stringMatching(/^test-only-/) }),
    );
    expect(request?.body).toContain('"mimeType":"image/png"');
    expect(request?.body).toContain(Buffer.from('private-image-bytes').toString('base64'));
    expect(request?.body).not.toContain(process.env['GEMINI_API_KEY']);
  });

  it('forces non-chart output to a low-confidence WAIT result', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      providerResponse({
        ...validResult,
        isForexChart: false,
        instrument: 'guessed',
        timeframe: 'guessed',
        signal: 'BUY',
        confidence: 90,
      }),
    );

    const output = await new GeminiChartScanner().scan(Buffer.from('image'), 'image/jpeg');
    expect(output.result).toMatchObject({
      isForexChart: false,
      instrument: null,
      timeframe: null,
      signal: 'WAIT',
      confidence: 20,
    });
  });

  it('rejects schema-invalid provider output without returning it to callers', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(providerResponse({ ...validResult, signal: 'STRONG_BUY' }));

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_INVALID_RESPONSE'),
    );
  });

  it('maps invalid provider credentials to a safe non-secret failure code', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            status: 'INVALID_ARGUMENT',
            details: [{ reason: 'API_KEY_INVALID' }],
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_AUTH_FAILED'),
    );
  });

  it('maps quota exhaustion without exposing the provider response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 429 }));

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_RATE_LIMITED'),
    );
  });

  it('maps a safety-blocked response to a safe refusal code', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_REFUSAL'),
    );
  });

  it('fails closed when the server credential is not configured', async () => {
    delete process.env['GEMINI_API_KEY'];
    const fetchMock = jest.spyOn(global, 'fetch');

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_NOT_CONFIGURED'),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps an aborted request to the timeout failure code', async () => {
    const aborted = new Error('request aborted');
    aborted.name = 'AbortError';
    jest.spyOn(global, 'fetch').mockRejectedValue(aborted);

    await expect(new GeminiChartScanner().scan(Buffer.from('image'), 'image/png')).rejects.toEqual(
      new ChartProviderError('AI_PROVIDER_TIMEOUT'),
    );
  });
});
