import as from '../as.json';
import en from '../en.json';
import hi from '../hi.json';
import { t } from '../index';

const keysOf = (messages: object) =>
  Object.keys(messages)
    .filter((key) => !key.startsWith('_'))
    .sort();

describe('i18n', () => {
  it('has the same keys in every language', () => {
    expect(keysOf(as)).toEqual(keysOf(en));
    expect(keysOf(hi)).toEqual(keysOf(en));
  });

  it('fills placeholders', () => {
    expect(t('safety.dangerSigns', { number: 108 }, 'en')).toContain('ambulance on 108');
  });

  it('leaves unknown placeholders untouched', () => {
    expect(t('safety.dangerSigns', {}, 'en')).toContain('{number}');
  });
});
