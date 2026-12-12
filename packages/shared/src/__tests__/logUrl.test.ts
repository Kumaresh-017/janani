import { describe, expect, it } from 'vitest';
import { scrubUrl } from '../logUrl';

describe('scrubUrl', () => {
  it('hides coordinates and other query values but keeps the path', () => {
    expect(scrubUrl('/onboarding/ashas?lat=10.0313&lng=78.3388')).toBe('/onboarding/ashas?lat=…&lng=…');
    expect(scrubUrl('/x?q=%E0%AE%AE')).toBe('/x?q=…');
  });
  it('keeps safe keys, bare flags and URLs without a query', () => {
    expect(scrubUrl('/onboarding/file?kind=card')).toBe('/onboarding/file?kind=card');
    expect(scrubUrl('/a?flag&kind=x&lat=1')).toBe('/a?flag&kind=x&lat=…');
    expect(scrubUrl('/me')).toBe('/me');
  });
});
