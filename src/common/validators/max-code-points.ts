import { buildMessage, ValidateBy, ValidationOptions } from 'class-validator';

/*
 * 字串長度上限，用 Unicode code point 計算，和 MariaDB utf8mb4 的 VARCHAR(n) 算法相同。
 *
 * class-validator 的 @MaxLength 不會把字元後面的 U+FE0E / U+FE0F（例如「❤️」的第二個 code point）算進長度，
 * 但 DB 會算：1000 個「❤️」通過 @MaxLength(1000)，寫進 VARCHAR(1000) 時是 2000 個字元，API 回 500。
 * 錯誤訊息和 @MaxLength 相同。
 */

/** 字串的 code point 數（字串的 iterator 以 code point 為單位，emoji 的 surrogate pair 算 1 個） */
export function codePointLength(value: string): number {
  return [...value].length;
}

export function MaxCodePoints(
  max: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'maxCodePoints',
      constraints: [max],
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && codePointLength(value) <= max,
        defaultMessage: buildMessage(
          (eachPrefix) =>
            `${eachPrefix}$property must be shorter than or equal to $constraint1 characters`,
          validationOptions,
        ),
      },
    },
    validationOptions,
  );
}
