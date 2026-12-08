// Signs the Mac app with Snippy's own self-signed certificate
// (build/snippy-signing-cert.pem; the private half only lives in the
// MAC_CERT_P12 repository secret). Used by CI, see build-installers.yml.
//
// electron-builder only picks a certificate by name once macOS trusts it, and
// GitHub's Mac build machines no longer let a build mark a certificate as
// trusted. So the build keeps identity "-" and this hook swaps in our
// certificate by its fingerprint. codesign doesn't need the certificate to be
// trusted to sign with it, and electron-builder has already imported it into
// the temporary build keychain (opts.keychain) from CSC_LINK.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate } = require('node:crypto');
const { signAsync } = require('@electron/osx-sign');

exports.sign = async function sign(opts) {
  // Without the build keychain the certificate isn't there to sign with.
  // Stop rather than ship an ad-hoc build, which would make every Mac user
  // allow Snippy again.
  if (!opts.keychain) throw new Error('mac-sign: no signing keychain; is CSC_LINK set?');
  const pem = fs.readFileSync(path.join(__dirname, 'snippy-signing-cert.pem'), 'utf8');
  const identity = new X509Certificate(pem).fingerprint.replace(/:/g, '');
  console.log(`  • signing with the Snippy certificate  sha1=${identity}`);
  await signAsync({ ...opts, identity, identityValidation: false });
};
