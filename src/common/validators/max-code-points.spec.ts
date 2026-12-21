import { validate } from 'class-validator';
import { codePointLength, MaxCodePoints } from './max-code-points';

describe('codePointLength', () => {
  it.each([
    ['ASCII', 'abc', 3],
    ['中文', '雲動力', 3],
    ['emoji（surrogate pair）算 1 個', '😀', 1],
    ['「❤️」是 U+2764 + U+FE0F，算 2 個', '❤️', 2],
    ['空字串', '', 0],
  ])('%s', (_case, value, expected) => {
    expect(codePointLength(value)).toBe(expected);
  });
});

describe('@MaxCodePoints', () => {
  class Target {
    @MaxCodePoints(3)
    value: unknown;
  }

  const errorsFor = async (value: unknown) => {
    const target = new Target();
    target.value = value;
    return validate(target);
  };

  it('剛好上限通過', async () => {
    await expect(errorsFor('😀😀😀')).resolves.toHaveLength(0);
  });

  it('超過上限：訊息和 @MaxLength 相同', async () => {
    const errors = await errorsFor('❤️❤️');
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toEqual({
      maxCodePoints: 'value must be shorter than or equal to 3 characters',
    });
  });

  it('不是字串就不通過', async () => {
    await expect(errorsFor(123)).resolves.toHaveLength(1);
  });
});
