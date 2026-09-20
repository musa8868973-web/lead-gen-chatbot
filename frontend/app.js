/**
 * app.js
 * -----------------------------------------------------------------------
 * Client-side logic for the embeddable Lead Generation Chat Widget.
 *
 * Responsible for:
 *  - Session bootstrapping (POST /api/chat/start)
 *  - Rendering bot/user messages, quick-reply buttons, and a typing indicator
 *  - Switching the input control based on the step's inputType
 *    (quick_reply / text / email / phone / none)
 *  - Lightweight client-side validation mirroring the backend rules,
 *    for instant feedback before the round-trip confirms it
 *  - Sending user answers to POST /api/chat/message and rendering replies
 * -----------------------------------------------------------------------
 */

(function () {
  'use strict';

  // Point this at your backend if the widget is hosted on a different
  // origin than the API (e.g. embedded via a <script> tag on another site).
  const API_BASE_URL = window.location.origin;

  /* ------------------------------------------------------------------ */
  /*  DOM references                                                     */
  /* ------------------------------------------------------------------ */
  const toggleBtn = document.getElementById('lgc-toggle-btn');
  const closeBtn = document.getElementById('lgc-close-btn');
  const chatWindow = document.getElementById('lgc-chat-window');
  const messagesEl = document.getElementById('lgc-messages');
  const quickRepliesEl = document.getElementById('lgc-quick-replies');
  const inputForm = document.getElementById('lgc-input-form');
  const textInput = document.getElementById('lgc-text-input');
  const sendBtn = document.getElementById('lgc-send-btn');

  /* ------------------------------------------------------------------ */
  /*  Widget state                                                        */
  /* ------------------------------------------------------------------ */
  const state = {
    sessionId: null,
    step: null,
    inputType: 'none',
    isWaitingForBot: false,
    hasStarted: false,
  };

  /* ------------------------------------------------------------------ */
  /*  Client-side validation (mirrors backend/leadController.js)          */
  /* ------------------------------------------------------------------ */
  const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  const PHONE_REGEX = /^\+?[0-9]{1,3}?[-.\s]?\(?[0-9]{2,4}\)?[-.\s]?[0-9]{3,4}[-.\s]?[0-9]{3,4}$/;

  function clientValidate(inputType, value) {
    const trimmed = (value || '').trim();
    if (trimmed.length === 0) return 'Please enter a response.';

    if (inputType === 'email' && !EMAIL_REGEX.test(trimmed)) {
      return 'That email address looks invalid. Please use the format name@company.com.';
    }
    if (inputType === 'phone') {
      const digitsOnly = trimmed.replace(/[^0-9]/g, '');
      if (!PHONE_REGEX.test(trimmed) || digitsOnly.length < 7 || digitsOnly.length > 15) {
        return 'That phone number looks invalid. Please use a format like +1 555-123-4567.';
      }
    }
    if (inputType === 'text' && !/^[a-zA-Z\s.'-]{2,}$/.test(trimmed)) {
      return 'Please enter your full name using letters only (at least 2 characters).';
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /*  Rendering helpers                                                    */
  /* ------------------------------------------------------------------ */

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendMessage(sender, text) {
    const bubble = document.createElement('div');
    bubble.className = `lgc-msg ${sender}`;
    bubble.textContent = text;
    // Turn plain URLs into clickable links (e.g. the "Book a meeting" CTA).
    linkifyInPlace(bubble, text);
    messagesEl.appendChild(bubble);
    scrollToBottom();
  }

  function linkifyInPlace(el, text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    if (!urlRegex.test(text)) return;
    el.innerHTML = '';
    let lastIndex = 0;
    text.replace(urlRegex, (match, _url, offset) => {
      el.appendChild(document.createTextNode(text.slice(lastIndex, offset)));
      const a = document.createElement('a');
      a.href = match;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = match;
      el.appendChild(a);
      lastIndex = offset + match.length;
      return match;
    });
    el.appendChild(document.createTextNode(text.slice(lastIndex)));
  }

  function appendErrorMessage(text) {
    const bubble = document.createElement('div');
    bubble.className = 'lgc-msg error';
    bubble.textContent = text;
    messagesEl.appendChild(bubble);
    scrollToBottom();
  }

  function showTypingIndicator() {
    const typing = document.createElement('div');
    typing.className = 'lgc-typing';
    typing.id = 'lgc-typing-indicator';
    typing.innerHTML = '<span></span><span></span><span></span>';
    messagesEl.appendChild(typing);
    scrollToBottom();
  }

  function hideTypingIndicator() {
    const typing = document.getElementById('lgc-typing-indicator');
    if (typing) typing.remove();
  }

  function renderQuickReplies(options) {
    quickRepliesEl.innerHTML = '';
    if (!options || options.length === 0) {
      quickRepliesEl.classList.add('lgc-hidden');
      return;
    }
    quickRepliesEl.classList.remove('lgc-hidden');
    options.forEach((label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lgc-quick-reply-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => onUserSubmit(label));
      quickRepliesEl.appendChild(btn);
    });
  }

  function setInputMode(inputType) {
    state.inputType = inputType;

    if (inputType === 'quick_reply' || inputType === 'none') {
      inputForm.classList.add('lgc-hidden');
    } else {
      inputForm.classList.remove('lgc-hidden');
      textInput.value = '';
      textInput.type = inputType === 'email' ? 'email' : inputType === 'phone' ? 'tel' : 'text';
      textInput.placeholder =
        inputType === 'email'
          ? 'you@company.com'
          : inputType === 'phone'
          ? '+1 555-123-4567'
          : 'Type your message...';
      textInput.disabled = false;
      sendBtn.disabled = false;
      setTimeout(() => textInput.focus(), 50);
    }

    if (inputType !== 'quick_reply') {
      renderQuickReplies([]);
    }
  }

  function setBusy(isBusy) {
    state.isWaitingForBot = isBusy;
    textInput.disabled = isBusy;
    sendBtn.disabled = isBusy;
    Array.from(quickRepliesEl.querySelectorAll('button')).forEach((btn) => {
      btn.disabled = isBusy;
    });
  }

  /* ------------------------------------------------------------------ */
  /*  API calls                                                           */
  /* ------------------------------------------------------------------ */

  async function apiStartChat() {
    const response = await fetch(`${API_BASE_URL}/api/chat/start`, { method: 'POST' });
    if (!response.ok) throw new Error('Failed to start chat session.');
    return response.json();
  }

  async function apiSendMessage(sessionId, value) {
    const response = await fetch(`${API_BASE_URL}/api/chat/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, value }),
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data.error || 'Something went wrong.');
      err.payload = data;
      throw err;
    }
    return data;
  }

  /* ------------------------------------------------------------------ */
  /*  Conversation driver                                                  */
  /* ------------------------------------------------------------------ */

  function renderBotTurn(data) {
    state.sessionId = data.sessionId;
    state.step = data.step;

    (data.messages || []).forEach((m) => appendMessage('bot', m.text));
    setInputMode(data.inputType);
    renderQuickReplies(data.inputType === 'quick_reply' ? data.quickReplies : []);
  }

  async function initChat() {
    if (state.hasStarted) return;
    state.hasStarted = true;
    setBusy(true);
    showTypingIndicator();
    try {
      const data = await apiStartChat();
      await wait(500); // small delay so the typing indicator is perceptible
      hideTypingIndicator();
      renderBotTurn(data);
    } catch (err) {
      hideTypingIndicator();
      appendErrorMessage('Unable to connect to the chat service. Please refresh and try again.');
      console.error(err);
    } finally {
      setBusy(false);
    }
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function onUserSubmit(rawValue) {
    if (state.isWaitingForBot) return;
    const value = String(rawValue).trim();

    // Client-side validation for free-text style inputs (quick replies are
    // always valid since they come from a fixed button list).
    if (state.inputType !== 'quick_reply' && state.inputType !== 'none') {
      const validationError = clientValidate(state.inputType, value);
      if (validationError) {
        appendErrorMessage(validationError);
        return;
      }
    }

    appendMessage('user', value);
    renderQuickReplies([]);
    textInput.value = '';
    setBusy(true);
    showTypingIndicator();

    try {
      const data = await apiSendMessage(state.sessionId, value);
      await wait(500);
      hideTypingIndicator();
      renderBotTurn(data);
    } catch (err) {
      hideTypingIndicator();
      appendErrorMessage(err.message || 'Something went wrong. Please try again.');
      // Re-show quick replies if the server rejected an invalid quick-reply value.
      if (err.payload && err.payload.quickReplies) {
        renderQuickReplies(err.payload.quickReplies);
      }
      console.error(err);
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Event wiring                                                        */
  /* ------------------------------------------------------------------ */

  toggleBtn.addEventListener('click', () => {
    chatWindow.classList.toggle('lgc-hidden');
    if (!chatWindow.classList.contains('lgc-hidden')) {
      initChat();
    }
  });

  closeBtn.addEventListener('click', () => {
    chatWindow.classList.add('lgc-hidden');
  });

  inputForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!textInput.value.trim()) return;
    onUserSubmit(textInput.value);
  });
})();
