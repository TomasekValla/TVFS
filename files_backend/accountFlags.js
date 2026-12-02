'use strict';
// Account flags set from the admin page: disabled accounts (cannot log in, their sessions end at
// once) and the last login time per account. Kept in the data folder.
const dataStore = require('./dataStore');

const store = dataStore.open('accounts.json', () => ({ disabled: {}, lastLogin: {} }));
if (!store.data.disabled) store.data.disabled = {};
if (!store.data.lastLogin) store.data.lastLogin = {};
const own = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

function isDisabled(codename) { return own(store.data.disabled, codename) && store.data.disabled[codename] === true; }
function setDisabled(codename, disabled) {
    if (disabled) store.data.disabled[codename] = true; else delete store.data.disabled[codename];
    store.saveNow();
}
function noteLogin(codename) { store.data.lastLogin[codename] = Date.now(); store.save(); }
function lastLogin(codename) { return own(store.data.lastLogin, codename) ? store.data.lastLogin[codename] : null; }

module.exports = { isDisabled, setDisabled, noteLogin, lastLogin };
