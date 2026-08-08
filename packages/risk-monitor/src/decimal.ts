const SCALE_DIGITS = 6;
const SCALE = 1_000_000n;
const DECIMAL_PATTERN = /^-?(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/;

export interface Decimal {
  toString(): string;
  lessThan(other: Decimal): boolean;
  greaterThan(other: Decimal): boolean;
  negated(): Decimal;
  absolute(): Decimal;
}

export class SimpleDecimal implements Decimal {
  private readonly raw: bigint;

  private constructor(raw: bigint) {
    this.raw = raw;
  }

  public static fromNumber(value: number): SimpleDecimal {
    if (!Number.isFinite(value)) {
      throw new Error('Decimal number must be finite');
    }
    return SimpleDecimal.fromString(value.toString());
  }

  public static fromString(value: string): SimpleDecimal {
    if (!DECIMAL_PATTERN.test(value)) {
      throw new Error('Decimal must use canonical Decimal(20,6) precision');
    }
    const negative = value.startsWith('-');
    const unsigned = negative ? value.slice(1) : value;
    const [intPart = '0', fractional = ''] = unsigned.split('.');
    const raw = BigInt(intPart) * SCALE + BigInt(fractional.padEnd(SCALE_DIGITS, '0'));
    return new SimpleDecimal(negative ? -raw : raw);
  }

  public static fromRaw(raw: bigint): SimpleDecimal {
    return new SimpleDecimal(raw);
  }

  public toString(): string {
    const abs = this.raw < 0n ? -this.raw : this.raw;
    const sign = this.raw < 0n ? '-' : '';
    const padded = abs.toString().padStart(SCALE_DIGITS + 1, '0');
    const intPart = padded.slice(0, -SCALE_DIGITS) || '0';
    const fracPart = padded.slice(-SCALE_DIGITS).replace(/0+$/, '');
    return `${sign}${intPart}${fracPart ? `.${fracPart}` : ''}`;
  }

  public lessThan(other: Decimal): boolean {
    return this.raw < (other as SimpleDecimal).raw;
  }

  public greaterThan(other: Decimal): boolean {
    return this.raw > (other as SimpleDecimal).raw;
  }

  public negated(): Decimal {
    return new SimpleDecimal(-this.raw);
  }

  public plus(other: SimpleDecimal): SimpleDecimal {
    return new SimpleDecimal(this.raw + other.raw);
  }

  public equals(other: SimpleDecimal): boolean {
    return this.raw === other.raw;
  }

  public absolute(): Decimal {
    return new SimpleDecimal(this.raw < 0n ? -this.raw : this.raw);
  }
}
