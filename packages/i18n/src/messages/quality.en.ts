import type { qualityFr } from './quality.fr';

export const qualityEn: typeof qualityFr = {
  levels: {
    verified: 'Verified',
    probable: 'Probable (catch-all)',
    unverified: 'Unverified',
    invalid: 'Invalid',
  },
  indexChange: {
    new: 'New in the index ({release})',
    closed: 'Reported closed ({release})',
  },
  checkedOn: 'checked on {date}',
  neverChecked: 'never checked',
  license: 'license {license}',
  bounce: {
    email: 'It bounced',
    phone: 'Wrong number',
    refunded: 'Reported. {credits} credit(s) refunded.',
    status: {
      refunded: 'credits refunded',
      partial: 'partly refunded (cap)',
      capped: 'refund cap reached',
      outside_window: 'too late',
      not_charged: 'nothing had been charged',
      already_refunded: 'already refunded',
      duplicate: 'already reported',
      license: 'recorded (license, no credits)',
    },
    none: 'No delivered record holds this value.',
  },
};
