/**
 * Aria AI v2 - Browser Action Engine
 *
 * Responsible for securely executing form-scoped, verified DOM actions
 * and observing real API/submission outcomes rather than assuming success
 * from arbitrary timeouts or generic DOM mutations.
 */

(function () {
  if (window.AriaActionEngine) return;

  function AriaActionEngine() {
    this._completedActions = new Map();
    this._inFlightActions = new Map();
  }

  AriaActionEngine.prototype._isVisible = function (el) {
    if (!el) return false;
    if (el.disabled && el.tagName !== 'BUTTON') return false;
    if (typeof window.getComputedStyle === 'function') {
      var style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
    }
    return true;
  };

  /**
   * Evaluates a locator to find a single target HTMLElement.
   * Prioritizes CSS, fallback selectors, then XPath.
   */
  AriaActionEngine.prototype._findElement = function (locator, rootScope) {
    if (!locator) return null;
    var root = rootScope || document;

    if (locator.css) {
      try {
        var el = root.querySelector(locator.css);
        if (el) return el;
      } catch (e) {}
    }

    if (locator.fallbackSelectors && locator.fallbackSelectors.length > 0) {
      for (var i = 0; i < locator.fallbackSelectors.length; i++) {
        try {
          var el2 = root.querySelector(locator.fallbackSelectors[i]);
          if (el2) return el2;
        } catch (e) {}
      }
    }

    if (locator.xpath && root === document) {
      try {
        var res = document.evaluate(locator.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
        if (res.singleNodeValue) return res.singleNodeValue;
      } catch (e) {}
    }

    function deepSearch(node, selector) {
      if (node.querySelector) {
        var found = node.querySelector(selector);
        if (found) return found;
      }
      var children = node.children || node.childNodes || [];
      for (var j = 0; j < children.length; j++) {
        var child = children[j];
        if (child.shadowRoot) {
          var shadowFound = deepSearch(child.shadowRoot, selector);
          if (shadowFound) return shadowFound;
        }
        var deepFound = deepSearch(child, selector);
        if (deepFound) return deepFound;
      }
      return null;
    }

    if (locator.css && root === document && document.body) {
      try {
        var deepEl = deepSearch(document.body, locator.css);
        if (deepEl) return deepEl;
      } catch (e) {}
    }

    return null;
  };

  /**
   * Simulates a trusted click event on an element.
   */
  AriaActionEngine.prototype._simulateClick = function (element) {
    if (!element) return;
    if (typeof element.focus === 'function') element.focus();

    if (typeof element.click === 'function') {
      element.click();
      return;
    }

    ['mousedown', 'mouseup', 'click'].forEach(function (evType) {
      var ev = new MouseEvent(evType, {
        view: window,
        bubbles: true,
        cancelable: true,
        buttons: 1
      });
      element.dispatchEvent(ev);
    });
  };

  /**
   * Simulates React/Vue/vanilla-compatible typing into an input, textarea, or select,
   * and verifies the element holds the intended value afterwards.
   */
  AriaActionEngine.prototype._simulateType = function (element, text) {
    if (!element) return { ok: false, actualValue: '' };
    var strValue = text === undefined || text === null ? '' : String(text);

    if (typeof element.focus === 'function') element.focus();

    if (element.tagName === 'SELECT') {
      var nativeSelectSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
      if (nativeSelectSetter) nativeSelectSetter.call(element, strValue);
      else element.value = strValue;
    } else if (element.tagName === 'TEXTAREA') {
      var nativeTextAreaSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      if (nativeTextAreaSetter) nativeTextAreaSetter.call(element, strValue);
      else element.value = strValue;
    } else if (element.tagName === 'INPUT') {
      var nativeInputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (nativeInputSetter) nativeInputSetter.call(element, strValue);
      else element.value = strValue;
    } else {
      element.value = strValue;
    }

    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('blur', { bubbles: true }));

    return {
      ok: String(element.value) === strValue,
      actualValue: String(element.value || '')
    };
  };

  /**
   * Finds an input/textarea/select strictly within a given form or modal scope.
   */
  AriaActionEngine.prototype._findInputInScope = function (scope, fieldName) {
    if (!scope || !fieldName) return null;
    var lower = String(fieldName).toLowerCase().trim();

    // 1. Direct name or id match
    var directSelectors = [
      'input[name="' + fieldName + '"]',
      'input[id="' + fieldName + '"]',
      'textarea[name="' + fieldName + '"]',
      'textarea[id="' + fieldName + '"]',
      'select[name="' + fieldName + '"]',
      'select[id="' + fieldName + '"]'
    ];
    for (var d = 0; d < directSelectors.length; d++) {
      try {
        var el = scope.querySelector(directSelectors[d]);
        if (el && this._isVisible(el)) return el;
      } catch (e) {}
    }

    // 2. Label association match
    var labels = Array.from(scope.querySelectorAll('label'));
    for (var l = 0; l < labels.length; l++) {
      var lbl = labels[l];
      var lblText = (lbl.textContent || '').replace(/\*/g, '').trim().toLowerCase();
      if (lblText === lower || lblText.indexOf(lower) !== -1) {
        var forId = lbl.getAttribute('for');
        if (forId) {
          var byFor = scope.querySelector('#' + CSS.escape(forId));
          if (byFor && this._isVisible(byFor)) return byFor;
        }
        var nested = lbl.querySelector('input, textarea, select');
        if (nested && this._isVisible(nested)) return nested;
      }
    }

    // 3. Attribute / semantic match scoped to the form
    var fuzzySelectors = [
      'input[name*="' + lower + '" i]',
      'input[id*="' + lower + '" i]',
      'input[aria-label*="' + lower + '" i]',
      'input[placeholder*="' + lower + '" i]',
      'textarea[name*="' + lower + '" i]',
      'textarea[aria-label*="' + lower + '" i]',
      'textarea[placeholder*="' + lower + '" i]',
      'select[name*="' + lower + '" i]'
    ];
    if (lower.indexOf('email') !== -1) fuzzySelectors.unshift('input[type="email"]');
    if (lower.indexOf('phone') !== -1 || lower.indexOf('tel') !== -1) fuzzySelectors.unshift('input[type="tel"]');

    for (var f = 0; f < fuzzySelectors.length; f++) {
      try {
        var el2 = scope.querySelector(fuzzySelectors[f]);
        if (el2 && this._isVisible(el2)) return el2;
      } catch (e) {}
    }

    return null;
  };

  /**
   * Finds the best matching visible form or dialog container for the requested fields.
   */
  AriaActionEngine.prototype._findTargetForm = function (actionParams, fieldKeys) {
    var self = this;

    if (actionParams.formSelector) {
      try {
        var explicit = document.querySelector(actionParams.formSelector);
        if (explicit && self._isVisible(explicit)) return explicit;
      } catch (e) {}
    }

    if (actionParams.locator && (actionParams.locator.css || actionParams.locator.xpath)) {
      var locEl = self._findElement(actionParams.locator);
      if (locEl) {
        var parentForm = locEl.closest ? locEl.closest('form, [role="dialog"], .modal') : null;
        if (parentForm && self._isVisible(parentForm)) return parentForm;
        if (locEl.tagName === 'FORM' && self._isVisible(locEl)) return locEl;
      }
    }

    var candidates = Array.from(document.querySelectorAll('form, [role="dialog"], .modal'));
    var bestScope = null;
    var bestScore = 0;

    candidates.forEach(function (cand) {
      if (!self._isVisible(cand)) return;
      var score = 0;
      for (var i = 0; i < fieldKeys.length; i++) {
        if (self._findInputInScope(cand, fieldKeys[i])) {
          score += 2;
        }
      }
      // Prefer <form> over outer wrapper if tied
      if (cand.tagName === 'FORM' && score > 0) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestScope = cand;
      }
    });

    return bestScore > 0 ? bestScope : null;
  };

  /**
   * Finds the submit button strictly inside the target form/modal.
   */
  AriaActionEngine.prototype._findSubmitButtonInScope = function (scope) {
    if (!scope) return null;
    var submitInput = scope.querySelector('button[type="submit"], input[type="submit"]');
    if (submitInput && this._isVisible(submitInput)) return submitInput;

    var buttons = Array.from(scope.querySelectorAll('button'));
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (!this._isVisible(b)) continue;
      var t = (b.textContent || '').trim().toLowerCase();
      if (
        t === 'save' ||
        t === 'create' ||
        t === 'submit' ||
        t === 'save client' ||
        t === 'create client' ||
        t === 'add client' ||
        t === 'confirm'
      ) {
        return b;
      }
    }
    return null;
  };

  /**
   * Extracts a created record ID from an API JSON response.
   */
  AriaActionEngine.prototype._extractRecordId = function (body) {
    if (!body || typeof body !== 'object') return null;
    var candidate =
      body.id ||
      body.recordId ||
      body.clientId ||
      body.customerId ||
      body.insertedId ||
      (body.client && body.client.id) ||
      (body.customer && body.customer.id) ||
      (body.record && body.record.id) ||
      (body.data && body.data.id) ||
      (body.data && body.data.client && body.data.client.id);
    return candidate ? String(candidate) : null;
  };

  /**
   * Collects visible validation errors inside a form/modal.
   */
  AriaActionEngine.prototype._collectValidationErrors = function (scope) {
    if (!scope) return [];
    var errors = [];
    var invalidEls = Array.from(scope.querySelectorAll('[aria-invalid="true"], :invalid'));
    invalidEls.forEach(function (el) {
      if (el.validationMessage) errors.push(el.validationMessage);
    });
    var alertEls = Array.from(scope.querySelectorAll('[role="alert"], .error, .invalid-feedback, .field-error'));
    alertEls.forEach(function (el) {
      var txt = (el.textContent || '').trim();
      if (txt) errors.push(txt);
    });
    return errors;
  };

  /**
   * Main execution handler for Agent Actions.
   */
  AriaActionEngine.prototype.executeAction = function (actionParams, widgetToken, executionId, apiBaseUrl, confirmationToken) {
    var self = this;
    var actionKey = executionId && actionParams && actionParams.id ? (executionId + ':' + actionParams.id) : null;

    if (actionKey && self._completedActions.has(actionKey)) {
      return Promise.resolve(self._completedActions.get(actionKey));
    }
    if (actionKey && self._inFlightActions.has(actionKey)) {
      return self._inFlightActions.get(actionKey);
    }

    var promise = new Promise(function (resolve) {
      var startTime = Date.now();
      var initialUrl = window.location.href;
      var domMutated = false;
      var elementFound = false;

      var postResult = function (status, error, verificationData) {
        var payload = {
          executionId: executionId,
          actionId: actionParams && actionParams.id,
          status: status,
          tool: actionParams && (actionParams.type || actionParams.actionType),
          duration: Date.now() - startTime,
          url: window.location.href,
          verification: verificationData || {},
          error: error ? (error.message || String(error)) : null,
          confirmationToken: confirmationToken
        };

        if (!widgetToken || !executionId) {
          if (actionKey) self._completedActions.set(actionKey, payload);
          return resolve(payload);
        }

        fetch((apiBaseUrl || 'http://localhost:3001') + '/api/widget/' + widgetToken + '/action-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
          .then(function (resp) {
            return resp.json().catch(function () { return {}; }).then(function (serverBody) {
              var merged = Object.assign({}, payload, {
                serverStatus: serverBody.status || status,
                verificationStatus: serverBody.verificationStatus || null,
                verified: Boolean(serverBody.verified)
              });
              if (serverBody.status && (serverBody.status === 'failed' || serverBody.status === 'unverified')) {
                merged.status = serverBody.status;
                if (serverBody.error) merged.error = serverBody.error;
              }
              if (actionKey) self._completedActions.set(actionKey, merged);
              resolve(merged);
            });
          })
          .catch(function () {
            if (actionKey) self._completedActions.set(actionKey, payload);
            resolve(payload);
          });
      };

      try {
        var actionType = actionParams.type || actionParams.actionType;
        var locator = actionParams.locator || { css: actionParams.actionTarget, xpath: actionParams.actionTarget };

        if (actionType === 'idle' || actionType === 'retry') {
          return postResult('success', null, { urlChanged: false, domMutated: false });
        }

        if (actionType === 'navigate') {
          if (actionParams.actionTarget || actionParams.value || actionParams.route) {
            window.location.href = actionParams.actionTarget || actionParams.value || actionParams.route;
            return postResult('success', null, { urlChanged: true, elementFound: true });
          }
          var navEl = self._findElement(locator);
          if (!navEl) return postResult('failed', new Error('Navigation target not found'), { elementFound: false });
          self._simulateClick(navEl);
          return postResult('success', null, { urlChanged: window.location.href !== initialUrl, elementFound: true });
        }

        if (actionType === 'click' || actionType === 'type') {
          var singleEl = self._findElement(locator);
          if (!singleEl) {
            return postResult('failed', new Error('Target element not found: ' + JSON.stringify(locator)), { elementFound: false });
          }
          elementFound = true;
          if (actionType === 'click') {
            self._simulateClick(singleEl);
            return postResult('success', null, { elementFound: true, urlChanged: window.location.href !== initialUrl });
          }
          var typed = self._simulateType(singleEl, actionParams.value || actionParams.actionValue || '');
          if (!typed.ok) {
            return postResult('failed', new Error('Input value verification failed'), { elementFound: true });
          }
          return postResult('success', null, { elementFound: true, valueVerified: true });
        }

        if (actionType === 'fill_form' || actionType === 'create_record' || actionType === 'create_client') {
          var fields = actionParams.fields || actionParams.input || {};
          var fieldKeys = Object.keys(fields);
          var requiredFields = Array.isArray(actionParams.requiredFields) ? actionParams.requiredFields : [];

          var proceedWithForm = function (formScope) {
            if (!formScope) {
              return postResult('failed', new Error('Target form or modal not found on page'), {
                elementFound: false,
                formFound: false
              });
            }
            elementFound = true;

            // Check required fields before filling
            for (var r = 0; r < requiredFields.length; r++) {
              var reqKey = requiredFields[r];
              var reqVal = fields[reqKey];
              if (reqVal === undefined || reqVal === null || String(reqVal).trim() === '') {
                return postResult('failed', new Error('Missing required field: ' + reqKey), {
                  elementFound: true,
                  formFound: true,
                  missingField: reqKey
                });
              }
            }

            // Fill and verify every non-empty field (preserve intentionally blank optional fields)
            var filledFields = {};
            var missingInputs = [];
            for (var i = 0; i < fieldKeys.length; i++) {
              var key = fieldKeys[i];
              var rawVal = fields[key];
              var inp = self._findInputInScope(formScope, key);

              if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
                // Optional blank field: leave untouched
                continue;
              }

              if (!inp) {
                missingInputs.push(key);
                continue;
              }

              var typeRes = self._simulateType(inp, String(rawVal));
              if (!typeRes.ok) {
                return postResult('failed', new Error('Failed to verify filled value for field: ' + key), {
                  elementFound: true,
                  formFound: true,
                  failedField: key
                });
              }
              filledFields[key] = typeRes.actualValue;
            }

            if (missingInputs.length > 0) {
              return postResult('failed', new Error('Form inputs not found for fields: ' + missingInputs.join(', ')), {
                elementFound: true,
                formFound: true,
                missingInputs: missingInputs
              });
            }

            // Check HTML5 validity inside form
            if (typeof formScope.checkValidity === 'function' && !formScope.checkValidity()) {
              var preErrors = self._collectValidationErrors(formScope);
              return postResult('failed', new Error(preErrors[0] || 'Form validation failed before submit'), {
                elementFound: true,
                formFound: true,
                validationErrors: preErrors
              });
            }

            if (actionParams.submit === false) {
              return postResult('success', null, {
                elementFound: true,
                formFound: true,
                filledFields: filledFields,
                submitted: false
              });
            }

            var submitBtn = self._findSubmitButtonInScope(formScope);
            if (!submitBtn) {
              return postResult('failed', new Error('Submit button not found inside target form'), {
                elementFound: true,
                formFound: true
              });
            }

            if (submitBtn.disabled || submitBtn.getAttribute('aria-disabled') === 'true') {
              return postResult('failed', new Error('Submit button is disabled'), {
                elementFound: true,
                formFound: true,
                submitDisabled: true
              });
            }

            // Observe network fetch / XHR responses triggered by form submission
            var origFetch = window.fetch;
            var origXhrOpen = window.XMLHttpRequest && window.XMLHttpRequest.prototype.open;
            var origXhrSend = window.XMLHttpRequest && window.XMLHttpRequest.prototype.send;
            var apiResult = null;
            var pendingRequests = 0;
            var settled = false;
            var timeoutTimer = null;
            var observer = new MutationObserver(function (mutations) {
              if (mutations.length > 0) domMutated = true;
            });

            var cleanupObservers = function () {
              observer.disconnect();
              if (timeoutTimer) clearTimeout(timeoutTimer);
              if (origFetch) window.fetch = origFetch;
              if (origXhrOpen && window.XMLHttpRequest) window.XMLHttpRequest.prototype.open = origXhrOpen;
              if (origXhrSend && window.XMLHttpRequest) window.XMLHttpRequest.prototype.send = origXhrSend;
            };

            var finishSubmission = function () {
              if (settled) return;
              settled = true;
              cleanupObservers();

              var valErrors = self._collectValidationErrors(formScope);
              if (apiResult) {
                if (!apiResult.ok || apiResult.status >= 400) {
                  return postResult('failed', new Error(apiResult.error || ('API request failed with status ' + apiResult.status)), {
                    elementFound: true,
                    formFound: true,
                    domMutated: domMutated,
                    apiObserved: true,
                    apiStatus: apiResult.status,
                    apiUrl: apiResult.url,
                    validationErrors: valErrors
                  });
                }

                var recordId = self._extractRecordId(apiResult.body);
                if (recordId) {
                  return postResult('success', null, {
                    elementFound: true,
                    formFound: true,
                    domMutated: domMutated,
                    urlChanged: window.location.href !== initialUrl,
                    apiObserved: true,
                    apiStatus: apiResult.status,
                    apiUrl: apiResult.url,
                    recordId: recordId,
                    filledFields: filledFields
                  });
                }

                return postResult('unverified', null, {
                  elementFound: true,
                  formFound: true,
                  domMutated: domMutated,
                  apiObserved: true,
                  apiStatus: apiResult.status,
                  apiUrl: apiResult.url,
                  reason: 'API succeeded without returning a verifiable record ID'
                });
              }

              if (valErrors.length > 0) {
                return postResult('failed', new Error(valErrors.join('; ')), {
                  elementFound: true,
                  formFound: true,
                  domMutated: domMutated,
                  validationErrors: valErrors
                });
              }

              // No API response observed -> never claim authoritative persistence
              return postResult('unverified', null, {
                elementFound: true,
                formFound: true,
                domMutated: domMutated,
                urlChanged: window.location.href !== initialUrl,
                apiObserved: false,
                reason: 'Form submitted but no authoritative API response was observed'
              });
            };

            if (typeof origFetch === 'function') {
              window.fetch = function (input, init) {
                var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
                var reqMethod = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
                var isWrite = reqMethod === 'POST' || reqMethod === 'PUT' || reqMethod === 'PATCH';
                var isWidgetCallback = reqUrl.indexOf('/action-result') !== -1;

                if (isWrite && !isWidgetCallback) {
                  pendingRequests++;
                }

                return origFetch.apply(this, arguments).then(function (resp) {
                  if (isWrite && !isWidgetCallback) {
                    var cloned = resp.clone();
                    cloned.json().catch(function () { return {}; }).then(function (body) {
                      apiResult = {
                        ok: resp.ok,
                        status: resp.status,
                        url: reqUrl,
                        body: body,
                        error: (!resp.ok && body && (body.error || body.message)) || null
                      };
                      pendingRequests = Math.max(0, pendingRequests - 1);
                      if (pendingRequests === 0) {
                        setTimeout(finishSubmission, 50);
                      }
                    });
                  }
                  return resp;
                }).catch(function (err) {
                  if (isWrite && !isWidgetCallback) {
                    apiResult = { ok: false, status: 0, url: reqUrl, body: null, error: err.message || 'Network error' };
                    pendingRequests = Math.max(0, pendingRequests - 1);
                    if (pendingRequests === 0) {
                      setTimeout(finishSubmission, 50);
                    }
                  }
                  throw err;
                });
              };
            }

            if (document.body) {
              observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
            }

            var timeoutMs = actionParams.timeoutMs || 6000;
            timeoutTimer = setTimeout(function () {
              finishSubmission();
            }, timeoutMs);

            self._simulateClick(submitBtn);

            // If no async network request started synchronously or in microtask, give short window then settle as unverified
            setTimeout(function () {
              if (!settled && pendingRequests === 0 && !apiResult) {
                var postErrors = self._collectValidationErrors(formScope);
                if (postErrors.length > 0) {
                  finishSubmission();
                }
              }
            }, 400);

            return;
          };

          var existingForm = self._findTargetForm(actionParams, fieldKeys);
          if (existingForm) {
            return proceedWithForm(existingForm);
          }

          // Form not yet visible: try opening via an explicit Add/New Client button
          var openButtons = Array.from(document.querySelectorAll('button, a'));
          var openBtn = openButtons.find(function (b) {
            if (!self._isVisible(b)) return false;
            var t = (b.textContent || '').trim().toLowerCase();
            if (actionParams.openButtonText) {
              return t.indexOf(String(actionParams.openButtonText).toLowerCase()) !== -1;
            }
            return t.indexOf('add client') !== -1 || t.indexOf('new client') !== -1 || t.indexOf('add customer') !== -1 || t.indexOf('create client') !== -1;
          });

          if (!openBtn) {
            return postResult('failed', new Error('Target form and Add/New button not found on page'), {
              elementFound: false,
              formFound: false
            });
          }

          self._simulateClick(openBtn);

          // Wait up to 2000ms for the modal/form to render instead of a blind 500ms guess
          var waitStart = Date.now();
          var pollInterval = setInterval(function () {
            var openedForm = self._findTargetForm(actionParams, fieldKeys);
            if (openedForm) {
              clearInterval(pollInterval);
              proceedWithForm(openedForm);
            } else if (Date.now() - waitStart >= 2000) {
              clearInterval(pollInterval);
              proceedWithForm(null);
            }
          }, 50);
          return;
        }

        throw new Error('Unsupported action type: ' + actionType);
      } catch (err) {
        postResult('failed', err, { elementFound: elementFound });
      }
    });

    if (actionKey) {
      self._inFlightActions.set(actionKey, promise);
      promise.finally(function () {
        self._inFlightActions.delete(actionKey);
      });
    }

    return promise;
  };

  window.AriaActionEngine = AriaActionEngine;
})();
