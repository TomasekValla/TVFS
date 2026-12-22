'use strict';
// Who this TVFS instance is: its name in pages, links and titles, its time zone and its privacy page. All of it comes
// from the environment, so a self-hosted copy needs no code change. The defaults are the original instance's.
const express = require('express');
const publicUrls = require('./publicUrls');

const env = (k, d) => {
    const v = process.env[k];
    return v && v.trim() ? v.trim() : d;
};

const BRAND = env('TVFS_BRAND', 'TomasekValla');
const NAME = env('TVFS_NAME', `${BRAND} Filestream System`);
const SHORT_NAME = env('TVFS_SHORT_NAME', 'TVFS');
const TIME_ZONE = env('TVFS_TIME_ZONE', 'Europe/Prague');
const PRIVACY_URL = env('TVFS_PRIVACY_URL', '/privacy');
// The text on the login gate of the upload page
const GATE_TEXT = env('TVFS_GATE_TEXT', `This site is a private and unlisted part of the ${BRAND} network. Uploading is only possible with an account given by its operator.`);
// The original instance (tvfs.tomasekvalla.cz) keeps its own wording and its old hosts
const IS_ORIGINAL = /(^|\.)tomasekvalla\.cz$/.test(new URL(publicUrls.PAGE).hostname);

try { new Intl.DateTimeFormat('en', { timeZone: TIME_ZONE }); }
catch (e) { throw new Error(`TVFS_TIME_ZONE "${TIME_ZONE}" is not a valid time zone (e.g. Europe/Prague, UTC)`); }

const publicInfo = () => ({
    name: NAME, brand: BRAND, shortName: SHORT_NAME, privacy: PRIVACY_URL, gate: GATE_TEXT, original: IS_ORIGINAL,
    page: publicUrls.PAGE, content: publicUrls.CONTENT,
});

// The pages load /api/instance.js before anything else; it sets window.TVFS_INSTANCE and fills every element marked
// data-tvfs="name|brand|shortName|gate", data-tvfs-href="privacy" and data-tvfs-placeholder, and shows the
// data-tvfs-only="selfhost" parts instead of the "original" ones. The original instance keeps its static texts.
function script() {
    const json = JSON.stringify(publicInfo()).replace(/</g, '\\u003c');
    return `window.TVFS_INSTANCE=${json};
(function(){var I=window.TVFS_INSTANCE;if(I.original)return;
function fill(){document.querySelectorAll('[data-tvfs]').forEach(function(e){var v=I[e.getAttribute('data-tvfs')];if(typeof v==='string')e.textContent=v;});
document.querySelectorAll('[data-tvfs-href]').forEach(function(e){var v=I[e.getAttribute('data-tvfs-href')];if(typeof v==='string')e.setAttribute('href',v);});
document.querySelectorAll('[data-tvfs-only]').forEach(function(e){e.hidden=e.getAttribute('data-tvfs-only')!=='selfhost';});
document.querySelectorAll('[data-tvfs-placeholder]').forEach(function(e){var v=I[e.getAttribute('data-tvfs-placeholder')];if(typeof v==='string')e.setAttribute('placeholder',v+'/files/videos/...');});
if(document.title)document.title=document.title.split('TomasekValla Filestream System').join(I.name);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fill);else fill();})();
`;
}

const router = express.Router();
router.get('/instance', (req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json(publicInfo());
});
router.get('/instance.js', (req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.type('application/javascript').send(script());
});

module.exports = { BRAND, NAME, SHORT_NAME, TIME_ZONE, PRIVACY_URL, IS_ORIGINAL, router };
