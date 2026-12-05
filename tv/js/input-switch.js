/*
 * Input switching requested by the phone.
 *
 * 2018+ Samsung TVs ignore KEY_HDMI1-4 sent over the network, so the phone can't pick an input
 * directly. Instead it launches this app with a deep link whose metaTag is
 * {"v":1,"t":"input","source":"HDMI1"}; this module reads it and switches the TV with the Tizen
 * TVWindow API (public privilege tv.window). To make the input the real full-screen picture
 * (not just a window inside this app) it then opens Samsung's TV viewer, falling back to showing
 * the input full-screen inside the app.
 *
 * Only acts on t === "input" requests; every other launch is left to app.js untouched.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BeanHouseInputSwitch = api;
  if (typeof window !== 'undefined' && typeof tizen !== 'undefined') api.install(window);
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TV_VIEWER_APP = 'org.tizen.tv-viewer';
  var FULL_SCREEN = ['0px', '0px', '1920px', '1080px'];

  /** "HDMI1" -> {type:"HDMI", number:1}; null for anything else. */
  function parseSourceId(id) {
    var match = /^HDMI([1-4])$/.exec(String(id || ''));
    return match ? { type: 'HDMI', number: Number(match[1]) } : null;
  }

  /**
   * Deep-link PAYLOAD value -> requested source, or null. Samsung wraps the metaTag as
   * {"values":"<metaTag>"}; the metaTag itself is versioned JSON.
   */
  function parseInputRequest(payloadValue) {
    var outer, meta;
    try { outer = JSON.parse(payloadValue); } catch (e) { return null; }
    var tag = outer && typeof outer.values === 'string' ? outer.values : null;
    if (!tag) return null;
    try { meta = JSON.parse(tag); } catch (e) { return null; }
    if (!meta || meta.v !== 1 || meta.t !== 'input') return null;
    return parseSourceId(meta.source);
  }

  /** Pick the connected video source matching {type, number}; null when not connected. */
  function pickSource(videoSources, wanted) {
    if (!videoSources || !wanted) return null;
    var list = videoSources.connected || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s && String(s.type).toUpperCase() === wanted.type && Number(s.number) === wanted.number) return s;
    }
    return null;
  }

  /** PAYLOAD value from the app's requested app-control, or null. */
  function readPayload(tizenApi) {
    try {
      var requested = tizenApi.application.getCurrentApplication().getRequestedAppControl();
      var data = requested && requested.appControl && requested.appControl.data || [];
      for (var i = 0; i < data.length; i++) {
        if (data[i].key === 'PAYLOAD' && data[i].value && data[i].value.length) return data[i].value[0];
      }
    } catch (e) {}
    return null;
  }

  function showNote(doc, text) {
    if (!doc || !doc.body) return;
    var note = doc.getElementById('bh-input-note');
    if (!note) {
      note = doc.createElement('div');
      note.id = 'bh-input-note';
      note.setAttribute('style', 'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:99999;' +
        'padding:18px 32px;border-radius:999px;background:rgba(20,16,13,.92);color:#F4EDE4;' +
        'font:500 30px sans-serif;box-shadow:0 8px 32px rgba(0,0,0,.5)');
      doc.body.appendChild(note);
    }
    note.textContent = text;
    clearTimeout(note._hide);
    note._hide = setTimeout(function () { if (note.parentNode) note.parentNode.removeChild(note); }, 4000);
  }

  function log(level, event, fields) {
    try {
      if (typeof window !== 'undefined' && window.BeanHouseLog && window.BeanHouseLog.event) window.BeanHouseLog.event(level, 'input', event, fields || {});
    } catch (e) {}
    try { console.log('[input] ' + event + ' ' + JSON.stringify(fields || {})); } catch (e) {}
  }

  /** Switch the TV to {type, number}: set the main window source, then hand off to the TV viewer. */
  function switchTo(win, wanted) {
    var tz = win.tizen, label = wanted.type + ' ' + wanted.number;
    showNote(win.document, 'Switching to ' + label + '…');
    log('INFO', 'switch_requested', { source: label });
    try {
      tz.systeminfo.getPropertyValue('VIDEOSOURCE', function (videoSources) {
        var source = pickSource(videoSources, wanted);
        if (!source) {
          log('WARN', 'source_not_connected', { source: label });
          showNote(win.document, label + ' has nothing connected');
          return;
        }
        tz.tvwindow.setSource(source, function () {
          log('INFO', 'source_set', { source: label });
          handOff(win, label);
        }, function (error) {
          log('WARN', 'set_source_failed', { source: label, error: error && error.name });
          showNote(win.document, 'Couldn’t switch to ' + label + (error && error.name ? ' (' + error.name + ')' : ''));
        }, 'MAIN');
      }, function (error) {
        log('WARN', 'video_sources_failed', { error: error && error.name });
        showNote(win.document, 'Couldn’t read the TV’s inputs');
      });
    } catch (error) {
      log('WARN', 'switch_threw', { error: error && error.name });
      showNote(win.document, 'Input switching isn’t available here');
    }
  }

  /** Make the switched input the real full-screen picture: open the TV viewer, else show it here. */
  function handOff(win, label) {
    var tz = win.tizen;
    try {
      tz.application.launch(TV_VIEWER_APP, function () {
        log('INFO', 'tv_viewer_launched', { source: label });
      }, function (error) {
        log('WARN', 'tv_viewer_launch_failed', { error: error && error.name });
        showFullScreen(win, label);
      });
    } catch (error) {
      log('WARN', 'tv_viewer_launch_threw', { error: error && error.name });
      showFullScreen(win, label);
    }
  }

  function showFullScreen(win, label) {
    try {
      win.tizen.tvwindow.show(function () {
        log('INFO', 'shown_in_app', { source: label });
      }, function (error) {
        log('WARN', 'show_failed', { error: error && error.name });
      }, FULL_SCREEN, 'MAIN');
    } catch (error) {
      log('WARN', 'show_threw', { error: error && error.name });
    }
  }

  function handleLaunch(win) {
    var wanted = parseInputRequest(readPayload(win.tizen));
    if (wanted) switchTo(win, wanted);
    return !!wanted;
  }

  function install(win) {
    var run = function () { handleLaunch(win); };
    if (win.document && win.document.readyState !== 'loading') setTimeout(run, 0);
    else win.addEventListener('DOMContentLoaded', run);
    // Already running: a new deep link arrives as an 'appcontrol' event.
    win.addEventListener('appcontrol', run);
  }

  return { parseSourceId: parseSourceId, parseInputRequest: parseInputRequest, pickSource: pickSource, handleLaunch: handleLaunch, install: install };
}));
