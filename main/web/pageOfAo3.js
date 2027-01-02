import { looksSignedIn, looksSignedOut } from './account/staleLogin';

/** Whether a page is one of AO3: each says at its top whether somebody is logged in. */
export const isFromAo3 = html => looksSignedIn(html) || looksSignedOut(html);

/**
 * Some networks answer in the place of AO3, with status 200, until the reader has signed in to them. What such a page
 * lacks says nothing about a work (updateScope.js).
 */
export class NotFromAo3Error extends Error {
  constructor(message) {
    super(message);
    this.name = 'NotFromAo3Error';
  }
}
