// Unit tests for the legacy community-space authority selector (issue #126).
// Only `at:space/<viewer did>/<spaceType>/<skey>` is accepted; others yield null.
import { describe, expect, it } from 'vitest';
import { selectOwnCommunitySpace } from './space';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const spaceType = 'space.chatmo.community';

describe('selectOwnCommunitySpace', () => {
  it('selects the viewer own authority space when present', () => {
    const spaces = [
      { space: `at:space/${bob}/${spaceType}/self` },
      { space: `at:space/${alice}/${spaceType}/self` },
    ];
    expect(selectOwnCommunitySpace(spaces, alice, spaceType)).toBe(
      `at:space/${alice}/${spaceType}/self`,
    );
  });

  it('returns null when listSpaces lists only another member community space', () => {
    const spaces = [{ space: `at:space/${bob}/${spaceType}/self` }];
    expect(selectOwnCommunitySpace(spaces, alice, spaceType)).toBeNull();
  });

  it('never prefix-matches another authority or another space type', () => {
    const spaces = [
      { space: `at:space/${alice}extra/${spaceType}/self` },
      { space: `at:space/${alice}/space.chatmo.direct/self` },
      { space: `at:space/${alice}/${spaceType}x/self` },
    ];
    expect(selectOwnCommunitySpace(spaces, alice, spaceType)).toBeNull();
  });

  it('returns null when the own space is absent from the page even with own other spaces', () => {
    const spaces = [
      { space: `at:space/${alice}/space.chatmo.direct/self` },
      { space: `at:space/${bob}/${spaceType}/self` },
    ];
    expect(selectOwnCommunitySpace(spaces, alice, spaceType)).toBeNull();
  });
});
