import { describe, expect, it } from 'vitest';
import { addressFromOpening } from '../src/domain/ar1/company';

describe('address offered from New company', () => {
  it('keeps typed lines whole and takes a Malaysian postcode and town from the end', () => {
    expect(
      addressFromOpening('No. 12, Jalan Ampang\nWisma QA\nJalan Fix, 50450 Kuala Lumpur'),
    ).toEqual({
      registeredLine1: 'No. 12, Jalan Ampang',
      registeredLine2: 'Wisma QA',
      registeredLine3: 'Jalan Fix',
      registeredPostcode: '50450',
      registeredTown: 'Kuala Lumpur',
      registeredCountry: 'MALAYSIA',
    });
  });
  it('splits a one-line address on commas', () => {
    expect(addressFromOpening('Level 5, Menara QA, Jalan Test, 50450 Kuala Lumpur')).toEqual({
      registeredLine1: 'Level 5',
      registeredLine2: 'Menara QA',
      registeredLine3: 'Jalan Test',
      registeredPostcode: '50450',
      registeredTown: 'Kuala Lumpur',
      registeredCountry: 'MALAYSIA',
    });
  });
  it('guesses no postcode or country when there is none, and nothing for no address', () => {
    expect(addressFromOpening('15 Jalan Contoh, Kuala Lumpur')).toEqual({
      registeredLine1: '15 Jalan Contoh',
      registeredLine2: 'Kuala Lumpur',
    });
    expect(addressFromOpening('  ')).toBeNull();
  });
});
