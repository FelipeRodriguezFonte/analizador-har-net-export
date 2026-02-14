(function () {
  "use strict";

  const PHASE_FALLBACK = {
    0: "NONE",
    1: "BEGIN",
    2: "END",
  };

  const INTERESTING_TIMELINE_EVENTS = [
    "URL_REQUEST_START_JOB",
    "URL_REQUEST_REDIRECTED",
    "URL_REQUEST_DELEGATE_RESPONSE_STARTED",
    "HTTP_TRANSACTION_READ_RESPONSE_HEADERS",
    "HTTP_TRANSACTION_SEND_REQUEST",
    "HTTP_TRANSACTION_HTTP2_SEND_REQUEST_HEADERS",
    "REQUEST_ALIVE",
    "CANCELLED",
    "CORS_PREFLIGHT_URL_REQUEST",
  ];

  const dom = {
    fileInput: document.getElementById("fileInput"),
    refreshBtn: document.getElementById("refreshBtn"),
    exportBtn: document.getElementById("exportBtn"),
    dropZone: document.getElementById("dropZone"),
    errorBox: document.getElementById("errorBox"),
    infoBox: document.getElementById("infoBox"),
    kpiGrid: document.getElementById("kpiGrid"),
    graphViewSelect: document.getElementById("graphViewSelect"),
    flowCountModeSelect: document.getElementById("flowCountModeSelect"),
    businessDomainSelect: document.getElementById("businessDomainSelect"),
    methodFilter: document.getElementById("methodFilter"),
    statusFilterInput: document.getElementById("statusFilterInput"),
    onlyXhrFetch: document.getElementById("onlyXhrFetch"),
    hideThirdParty: document.getElementById("hideThirdParty"),
    onlyPayload: document.getElementById("onlyPayload"),
    regexUrlInput: document.getElementById("regexUrlInput"),
    regexHeadersInput: document.getElementById("regexHeadersInput"),
    payloadSearchInput: document.getElementById("payloadSearchInput"),
    payloadCaseSensitive: document.getElementById("payloadCaseSensitive"),
    clearFiltersBtn: document.getElementById("clearFiltersBtn"),
    clearFlowSelectionBtn: document.getElementById("clearFlowSelectionBtn"),
    flowHint: document.getElementById("flowHint"),
    flowRows: document.getElementById("flowRows"),
    endpointBody: document.getElementById("endpointBody"),
    requestBody: document.getElementById("requestBody"),
    navigationBody: document.getElementById("navigationBody"),
    timelineBody: document.getElementById("timelineBody"),
    detailTabs: document.getElementById("detailTabs"),
    copyDetailBtn: document.getElementById("copyDetailBtn"),
    detailPre: document.getElementById("detailPre"),
  };

  const state = {
    lastJsonText: "",
    eventsCount: 0,
    timeTickOffset: NaN,
    allRequests: [],
    filteredRequests: [],
    groupedEndpoints: [],
    flowEdges: [],
    timelineRows: [],
    navigationRows: [],
    selectedRequestKey: "",
    selectedEndpointKey: "",
    selectedFlowKey: "",
    activeDetailTab: "summary",
    businessDomains: [],
    defaultBusinessDomain: "",
  };

  init();

  function init() {
    bindUploadEvents();
    bindFilterEvents();
    bindInteractionEvents();
    renderAllEmpty();
  }

  function bindUploadEvents() {
    dom.fileInput.addEventListener("change", function (event) {
      const file = event.target.files && event.target.files[0];
      if (file) {
        handleFile(file);
      }
    });

    dom.refreshBtn.addEventListener("click", function () {
      if (!state.lastJsonText) {
        setInfo("No hay archivo cargado todavía.");
        return;
      }
      try {
        const parsed = parseCaptureText(state.lastJsonText);
        applyParsedData(parsed);
        setInfo("Datos actualizados desde el último archivo cargado.");
      } catch (error) {
        showError(error.message || "No se pudieron actualizar los datos.");
      }
    });

    dom.dropZone.addEventListener("dragover", function (event) {
      event.preventDefault();
      dom.dropZone.classList.add("dragover");
    });

    dom.dropZone.addEventListener("dragleave", function () {
      dom.dropZone.classList.remove("dragover");
    });

    dom.dropZone.addEventListener("drop", function (event) {
      event.preventDefault();
      dom.dropZone.classList.remove("dragover");
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) {
        handleFile(file);
      }
    });
  }

  function bindFilterEvents() {
    const controls = [
      dom.graphViewSelect,
      dom.flowCountModeSelect,
      dom.businessDomainSelect,
      dom.methodFilter,
      dom.statusFilterInput,
      dom.onlyXhrFetch,
      dom.hideThirdParty,
      dom.onlyPayload,
      dom.regexUrlInput,
      dom.regexHeadersInput,
      dom.payloadSearchInput,
      dom.payloadCaseSensitive,
    ];

    controls.forEach(function (control) {
      control.addEventListener("input", applyFiltersAndRender);
      control.addEventListener("change", applyFiltersAndRender);
    });

    dom.clearFiltersBtn.addEventListener("click", function () {
      resetFilters();
      applyFiltersAndRender();
    });

    dom.clearFlowSelectionBtn.addEventListener("click", function () {
      state.selectedFlowKey = "";
      applyFiltersAndRender();
    });
  }

  function bindInteractionEvents() {
    dom.exportBtn.addEventListener("click", function () {
      exportCsv(state.filteredRequests);
    });

    dom.endpointBody.addEventListener("click", function (event) {
      const row = event.target.closest("tr[data-endpoint]");
      if (!row) {
        return;
      }
      const endpoint = row.dataset.endpoint;
      state.selectedEndpointKey = state.selectedEndpointKey === endpoint ? "" : endpoint;
      applyFiltersAndRender();
    });

    dom.requestBody.addEventListener("click", function (event) {
      const row = event.target.closest("tr[data-request]");
      if (!row) {
        return;
      }
      state.selectedRequestKey = row.dataset.request;
      renderRequestTable();
      renderDetailPanel();
    });

    dom.flowRows.addEventListener("click", function (event) {
      const button = event.target.closest("button[data-flow]");
      if (!button) {
        return;
      }
      const flowKey = button.dataset.flow;
      state.selectedFlowKey = state.selectedFlowKey === flowKey ? "" : flowKey;
      applyFiltersAndRender();
    });

    dom.detailTabs.addEventListener("click", function (event) {
      const button = event.target.closest("button[data-tab]");
      if (!button) {
        return;
      }
      state.activeDetailTab = button.dataset.tab;
      Array.from(dom.detailTabs.querySelectorAll("button[data-tab]")).forEach(function (node) {
        node.classList.toggle("active", node.dataset.tab === state.activeDetailTab);
      });
      renderDetailPanel();
    });

    dom.copyDetailBtn.addEventListener("click", function () {
      copyDetailText(dom.detailPre.textContent);
    });
  }

  function renderAllEmpty() {
    renderKpis([]);
    renderFlowMap([]);
    renderEndpointTable([]);
    renderRequestTable();
    renderNavigationTable([]);
    renderTimelineTable([]);
    renderDetailPanel();
  }

  async function handleFile(file) {
    clearMessages();
    setInfo("Leyendo " + file.name + "...");

    try {
      const text = await file.text();
      state.lastJsonText = text;

      setInfo("Parseando archivo y reconstruyendo flujo...");
      const parsed = parseCaptureText(text);
      applyParsedData(parsed);

      setInfo(
        "Archivo cargado: " +
          formatNumber(state.eventsCount) +
          " eventos, " +
          formatNumber(state.allRequests.length) +
          " requests reconstruidas."
      );
    } catch (error) {
      showError(error.message || "No se pudo procesar el archivo.");
      state.allRequests = [];
      state.filteredRequests = [];
      renderAllEmpty();
    }
  }

  function applyParsedData(parsed) {
    state.eventsCount = parsed.eventsCount;
    state.timeTickOffset = parsed.timeTickOffset;
    state.allRequests = parsed.requests;
    state.timelineRows = parsed.timelineRows;
    state.navigationRows = parsed.navigationRows;
    state.businessDomains = parsed.businessDomains;
    state.defaultBusinessDomain = parsed.defaultBusinessDomain;
    state.selectedRequestKey = "";
    state.selectedEndpointKey = "";
    state.selectedFlowKey = "";
    state.activeDetailTab = "summary";

    populateBusinessDomainSelect();
    populateMethodFilter();
    resetFilters();
    applyFiltersAndRender();
  }

  function parseCaptureText(rawText) {
    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch (error) {
      return parseExportedCsvText(rawText);
    }

    if (isHarPayload(payload)) {
      return parseHarPayload(payload);
    }

    return parseNetExportPayload(payload);
  }

  function parseExportedCsvText(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      throw new Error(
        "No se pudo interpretar el archivo. Formatos soportados: net-export (.json), HAR (.har) o CSV exportado por esta app."
      );
    }

    const header = rows[0].map(function (cell) {
      return String(cell || "")
        .replace(/^\ufeff/, "")
        .trim()
        .toLowerCase();
    });

    const columnIndex = {};
    header.forEach(function (name, idx) {
      columnIndex[name] = idx;
    });

    if (
      !Object.prototype.hasOwnProperty.call(columnIndex, "url") ||
      !Object.prototype.hasOwnProperty.call(columnIndex, "method") ||
      !Object.prototype.hasOwnProperty.call(columnIndex, "duration_ms")
    ) {
      throw new Error(
        "CSV no compatible. Importa un CSV generado por este analizador o un archivo net-export/HAR."
      );
    }

    const dataRows = rows.slice(1).filter(function (row) {
      return row.some(function (cell) {
        return String(cell || "").trim() !== "";
      });
    });

    const requests = dataRows
      .map(function (row, idx) {
        return parseExportedCsvRequest(row, idx, columnIndex);
      })
      .filter(Boolean)
      .map(finalizeRequest);

    if (!requests.length) {
      throw new Error("El CSV no contiene filas de requests válidas.");
    }

    assignTabAndFrameIds(requests);

    const timeTickOffset = 0;
    const timelineRows = buildTimelineRowsFromRequests(requests, timeTickOffset);
    const navigationRows = buildNavigationRows(requests, timeTickOffset);
    const businessDomains = buildBusinessDomainCandidates(requests);
    const defaultBusinessDomain = pickDefaultBusinessDomain(requests, businessDomains);

    return {
      eventsCount: requests.length,
      requests: requests.sort(function (a, b) {
        return b.startTime - a.startTime;
      }),
      timeTickOffset: timeTickOffset,
      timelineRows: timelineRows,
      navigationRows: navigationRows,
      businessDomains: businessDomains,
      defaultBusinessDomain: defaultBusinessDomain,
    };
  }

  function parseExportedCsvRequest(row, index, columnIndex) {
    function value(name) {
      const idx = columnIndex[name];
      if (!Number.isInteger(idx) || idx < 0 || idx >= row.length) {
        return "";
      }
      return String(row[idx] == null ? "" : row[idx]);
    }

    const url = readFirstString(value("url"));
    if (!url) {
      return null;
    }

    const method = readFirstString(value("method")) || "(N/A)";
    const duration = Math.max(0, toNumber(value("duration_ms")) || 0);

    const startTimeFromCsv = toNumber(value("start_time_ms"));
    const startTime = Number.isFinite(startTimeFromCsv) ? startTimeFromCsv : index * 1000;
    const endTimeFromCsv = toNumber(value("end_time_ms"));
    const endTime = Number.isFinite(endTimeFromCsv) ? endTimeFromCsv : startTime + duration;

    const statusInfo = parseStatusFromExportText(value("status"));
    const errorCol = readFirstString(value("error"));
    const errorText = errorCol || statusInfo.errorText || "";

    const typeUi = readFirstString(value("type"));
    const requestType = denormalizeRequestTypeFromUi(typeUi);

    const request = {
      key: "csv:" + String(index + 1) + ":" + String(stableNumericId(method + "|" + url + "|" + startTime)),
      sourceId: index + 1,
      sourceTypeName: "CSV_ENTRY",
      startTime: startTime,
      endTime: endTime,
      eventCount: 1,
      visibleEventCount: 1,
      url: url,
      host: readFirstString(value("host")) || "(sin host)",
      path: readFirstString(value("path")) || "(sin path)",
      method: method,
      statusCode: hasValidStatusCode(statusInfo.statusCode) ? statusInfo.statusCode : null,
      errorText: errorText,
      requestType: requestType,
      initiator: "",
      mainOrigin: readFirstString(value("main_origin")),
      frameEntry: "",
      topFramePrimary: "",
      networkIsolationKey: "",
      siteForCookies: "",
      fromCache: false,
      sentBytes: Math.max(0, toNumber(value("sent_bytes")) || 0),
      receivedBytes: Math.max(0, toNumber(value("received_bytes")) || 0),
      totalBytes: Math.max(0, toNumber(value("total_bytes")) || 0),
      duration: duration,
      requestHeaders: value("request_headers"),
      requestBodyMime: readFirstString(value("request_body_mime")),
      requestBodyText: value("request_body"),
      responseHeaders: value("response_headers"),
      responseContentType: "",
      responseBodyEncoding: readFirstString(value("response_body_encoding")),
      responseBodyText: value("response_body"),
      redirectLocations: [],
      hasPayload: parseBooleanText(value("has_payload")) || Boolean(value("response_body")),
      timeline: [
        {
          time: startTime,
          type: "CSV_IMPORT",
          phase: "NONE",
          detail: "row=" + String(index + 1),
        },
      ],
      eventSamples: [
        {
          time: startTime,
          type: "CSV_IMPORT",
          phase: "NONE",
          detail: "method=" + method + " | url=" + compactPage(url),
          params: shallowCloneParams({
            source: readFirstString(value("source")),
            tab: readFirstString(value("tab")),
            frame: readFirstString(value("frame")),
          }),
        },
      ],
      endpointKey: "",
      endpointLabel: readFirstString(value("endpoint")),
      resourceType: "other",
      registrableDomain: "",
      tabId: readFirstString(value("tab")) || "1",
      frameId: readFirstString(value("frame")) || "0",
      sourceLabel: readFirstString(value("source")) || "csv",
      searchBlob: "",
      tabGroupKey: readFirstString(value("tab")) || "",
    };

    if (!request.endpointLabel) {
      request.endpointLabel = "";
    }

    return request;
  }

  function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let i = 0;
    let inQuotes = false;

    while (i < text.length) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        cell += ch;
        i += 1;
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
        i += 1;
        continue;
      }

      if (ch === ",") {
        row.push(cell);
        cell = "";
        i += 1;
        continue;
      }

      if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
        i += 1;
        continue;
      }

      if (ch === "\r") {
        i += 1;
        continue;
      }

      cell += ch;
      i += 1;
    }

    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }

    return rows.filter(function (record) {
      return record.some(function (item) {
        return String(item || "").trim() !== "";
      });
    });
  }

  function parseStatusFromExportText(text) {
    const raw = String(text || "").trim();
    if (!raw || raw === "-") {
      return {
        statusCode: null,
        errorText: "",
      };
    }

    const codeMatch = raw.match(/\b(\d{3})\b/);
    const statusCode = codeMatch ? Number(codeMatch[1]) : null;

    const upper = raw.toUpperCase();
    const looksError = upper.indexOf("NET_ERROR") !== -1 || upper.indexOf("ERR_") !== -1;

    return {
      statusCode: statusCode,
      errorText: looksError ? raw : "",
    };
  }

  function denormalizeRequestTypeFromUi(typeUi) {
    const type = String(typeUi || "").trim().toLowerCase();
    if (!type) {
      return "other";
    }
    if (type === "main_frame") {
      return "main frame";
    }
    if (type === "sub_frame") {
      return "subframe";
    }
    return type;
  }

  function parseBooleanText(value) {
    const normalized = String(value || "")
      .trim()
      .toLowerCase();
    return (
      normalized === "true" ||
      normalized === "1" ||
      normalized === "yes" ||
      normalized === "si" ||
      normalized === "sí"
    );
  }

  function parseNetExportPayload(payload) {
    const rawEvents = extractEvents(payload);
    if (!rawEvents.length) {
      throw new Error(
        "No se encontraron eventos válidos en el archivo. Soportado: net-export (.json), HAR (.har) o CSV exportado por esta app."
      );
    }

    const constants = payload.constants || {};
    const maps = {
      eventTypes: createIdToNameMap(constants.logEventTypes, constants.eventTypes, constants.netLogEventTypes),
      sourceTypes: createIdToNameMap(constants.logSourceType, constants.logSourceTypes, constants.sourceTypes),
      phaseTypes: createIdToNameMap(constants.logEventPhase, constants.eventPhases, constants.phaseTypes),
      netErrors: createIdToNameMap(constants.netError),
    };

    const events = rawEvents
      .map(function (event, index) {
        return normalizeEvent(event, index, maps);
      })
      .filter(Boolean)
      .sort(function (a, b) {
        return a.time - b.time || a.index - b.index;
      });

    const requests = buildRequests(events, maps.netErrors);
    assignTabAndFrameIds(requests);

    const timeTickOffset = toNumber(constants.timeTickOffset);
    const timelineRows = buildTimelineRowsFromRequests(requests, timeTickOffset);
    const navigationRows = buildNavigationRows(requests, timeTickOffset);
    const businessDomains = buildBusinessDomainCandidates(requests);
    const defaultBusinessDomain = pickDefaultBusinessDomain(requests, businessDomains);

    return {
      eventsCount: events.length,
      requests: requests,
      timeTickOffset: Number.isFinite(timeTickOffset) ? timeTickOffset : NaN,
      timelineRows: timelineRows,
      navigationRows: navigationRows,
      businessDomains: businessDomains,
      defaultBusinessDomain: defaultBusinessDomain,
    };
  }

  function isHarPayload(payload) {
    return Boolean(
      payload &&
        typeof payload === "object" &&
        payload.log &&
        typeof payload.log === "object" &&
        Array.isArray(payload.log.entries)
    );
  }

  function parseHarPayload(payload) {
    const log = payload.log || {};
    const entries = Array.isArray(log.entries) ? log.entries : [];
    if (!entries.length) {
      throw new Error("El HAR no contiene entradas en log.entries.");
    }

    const pagesById = new Map();
    if (Array.isArray(log.pages)) {
      log.pages.forEach(function (page, index) {
        if (!page || typeof page !== "object") {
          return;
        }
        const key = readFirstString(page.id, page._id) || "page-" + String(index + 1);
        pagesById.set(key, page);
      });
    }

    const requests = entries
      .map(function (entry, index) {
        return buildHarRequest(entry, index, pagesById);
      })
      .filter(Boolean)
      .map(finalizeRequest)
      .sort(function (a, b) {
        return b.startTime - a.startTime;
      });

    if (!requests.length) {
      throw new Error("No se pudieron reconstruir requests desde el HAR.");
    }

    assignTabAndFrameIds(requests);

    const timeTickOffset = 0;
    const timelineRows = buildTimelineRowsFromRequests(requests, timeTickOffset);
    const navigationRows = buildNavigationRows(requests, timeTickOffset);
    const businessDomains = buildBusinessDomainCandidates(requests);
    const defaultBusinessDomain = pickDefaultBusinessDomain(requests, businessDomains);

    return {
      eventsCount: entries.length,
      requests: requests,
      timeTickOffset: timeTickOffset,
      timelineRows: timelineRows,
      navigationRows: navigationRows,
      businessDomains: businessDomains,
      defaultBusinessDomain: defaultBusinessDomain,
    };
  }

  function buildHarRequest(entry, index, pagesById) {
    if (!entry || typeof entry !== "object") {
      return null;
    }

    const req = entry.request && typeof entry.request === "object" ? entry.request : {};
    const res = entry.response && typeof entry.response === "object" ? entry.response : {};
    const content = res.content && typeof res.content === "object" ? res.content : {};
    const page = entry.pageref && pagesById.has(entry.pageref) ? pagesById.get(entry.pageref) : null;

    const url = readFirstString(req.url);
    if (!url) {
      return null;
    }

    const startedMs = Date.parse(readFirstString(entry.startedDateTime));
    const startTime = Number.isFinite(startedMs) ? startedMs : index * 1000;
    const duration = normalizeHarDuration(entry.time);
    const endTime = startTime + duration;
    const statusCandidate = toNumber(res.status);
    const statusCode = hasValidStatusCode(statusCandidate) ? statusCandidate : null;

    const method = readFirstString(req.method).toUpperCase() || "(N/A)";
    const requestHeaders = normalizeHarHeaders(req.headers);
    const requestBody = extractHarRequestBody(req);
    const responseHeaders = normalizeHarHeaders(res.headers);
    const responseContentType =
      readFirstString(content.mimeType) || parseContentTypeFromHeaders(responseHeaders);
    const responseBody = extractHarResponseBody(content, responseContentType);

    const redirectURL = readFirstString(res.redirectURL);
    const sentBytes = normalizeHarBytes(req.bodySize) + normalizeHarBytes(req.headersSize);
    const receivedBytes =
      normalizeHarBytes(res.bodySize) ||
      normalizeHarBytes(content.size) ||
      normalizeHarBytes(res._transferSize) ||
      0;

    const requestType = inferHarRequestType(entry, responseContentType, url);
    const pageUrl = page ? readFirstString(page.title, page._url) : "";
    const pageHost = extractHostFromInitiator(pageUrl);
    const initiator =
      inferHarInitiator(entry, req, pageUrl) || pageUrl || extractHostFromInitiator(url) || "";

    const eventSamples = [
      {
        time: startTime,
        type: "HAR_REQUEST_START",
        phase: "NONE",
        detail: "method=" + method + " | url=" + compactPage(url),
        params: shallowCloneParams({
          url: url,
          method: method,
          pageref: readFirstString(entry.pageref),
          resourceType: readFirstString(entry._resourceType, entry._resourceTypeHint),
        }),
      },
      {
        time: endTime,
        type: "HAR_RESPONSE_END",
        phase: "NONE",
        detail:
          "status=" +
          String(statusCode || "-") +
          " | body=" +
          String(receivedBytes) +
          " | mime=" +
          String(responseContentType || "-"),
        params: shallowCloneParams({
          status: statusCode || readFirstString(res.statusText),
          mimeType: responseContentType,
          fromCache: Boolean(entry.cache && typeof entry.cache === "object" && Object.keys(entry.cache).length),
        }),
      },
    ];

    const timeline = eventSamples.map(function (event) {
      return {
        time: event.time,
        type: event.type,
        phase: event.phase,
        detail: event.detail,
      };
    });

    const request = {
      key:
        "har:" +
        String(index + 1) +
        ":" +
        String(stableNumericId(method + "|" + url + "|" + readFirstString(entry.startedDateTime))),
      sourceId: index + 1,
      sourceTypeName: "HAR_ENTRY",
      startTime: startTime,
      endTime: endTime,
      eventCount: 2,
      visibleEventCount: 2,
      url: url,
      host: "(sin host)",
      path: "(sin path)",
      method: method,
      statusCode: statusCode,
      errorText: inferHarError(entry, res, statusCode),
      requestType: requestType,
      initiator: initiator,
      mainOrigin: pageHost ? "https://" + pageHost : "",
      frameEntry: "",
      topFramePrimary: "",
      networkIsolationKey: "",
      siteForCookies: "",
      fromCache: inferHarFromCache(entry, res),
      sentBytes: sentBytes,
      receivedBytes: receivedBytes,
      totalBytes: Math.max(0, sentBytes + receivedBytes),
      duration: duration,
      requestHeaders: requestHeaders,
      requestBodyMime: requestBody.mimeType,
      requestBodyText: requestBody.text,
      responseHeaders: responseHeaders,
      responseContentType: responseContentType,
      responseBodyEncoding: responseBody.encoding,
      responseBodyText: responseBody.text,
      redirectLocations: redirectURL && redirectURL !== url ? [redirectURL] : [],
      hasPayload: inferHarHasPayload(entry, res, content, receivedBytes, responseBody.text),
      timeline: timeline,
      eventSamples: eventSamples,
      endpointKey: "",
      endpointLabel: "",
      resourceType: "other",
      registrableDomain: "",
      tabId: "1",
      frameId: "0",
      sourceLabel: "har",
      searchBlob: "",
      tabGroupKey: readFirstString(entry.pageref, entry._pageId, entry._tabId),
    };

    if (request.requestType === "subframe" && readFirstString(entry._frameId)) {
      request.frameId = String(entry._frameId);
    }

    return request;
  }

  function normalizeHarDuration(value) {
    const num = toNumber(value);
    if (!Number.isFinite(num) || num < 0) {
      return 0;
    }
    return num;
  }

  function normalizeHarBytes(value) {
    const num = toNumber(value);
    if (!Number.isFinite(num) || num < 0) {
      return 0;
    }
    return num;
  }

  function normalizeHarHeaders(headers) {
    if (!Array.isArray(headers)) {
      return "";
    }
    return headers
      .map(function (header) {
        if (!header || typeof header !== "object") {
          return "";
        }
        const name = readFirstString(header.name);
        if (!name) {
          return "";
        }
        return name + ": " + String(header.value == null ? "" : header.value);
      })
      .filter(Boolean)
      .join("\n");
  }

  function extractHarRequestBody(requestObj) {
    const postData = requestObj && requestObj.postData && typeof requestObj.postData === "object"
      ? requestObj.postData
      : {};

    const mimeType = readFirstString(postData.mimeType);
    const text = typeof postData.text === "string" ? postData.text : "";
    if (text) {
      return {
        mimeType: mimeType,
        text: text,
      };
    }

    if (Array.isArray(postData.params) && postData.params.length) {
      const lines = postData.params.map(function (param) {
        if (!param || typeof param !== "object") {
          return "";
        }
        const key = readFirstString(param.name) || "(param)";
        const value = param.value == null ? "" : String(param.value);
        return key + "=" + value;
      }).filter(Boolean);

      return {
        mimeType: mimeType,
        text: lines.join("\n"),
      };
    }

    return {
      mimeType: mimeType,
      text: "",
    };
  }

  function extractHarResponseBody(content, mimeType) {
    const rawText = typeof content.text === "string" ? content.text : "";
    const encoding = readFirstString(content.encoding).toLowerCase();

    if (!rawText) {
      return {
        encoding: encoding,
        text: "",
      };
    }

    if (encoding === "base64") {
      if (!isTextLikeMimeType(mimeType)) {
        return {
          encoding: encoding,
          text: "[payload binario en base64, longitud=" + String(rawText.length) + " caracteres]",
        };
      }
      return {
        encoding: encoding,
        text: decodeBase64ToUtf8(rawText, mimeType),
      };
    }

    return {
      encoding: encoding,
      text: rawText,
    };
  }

  function decodeBase64ToUtf8(base64Text, mimeType) {
    try {
      if (typeof atob !== "function") {
        return base64Text;
      }

      const binary = atob(base64Text);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }

      if (typeof TextDecoder !== "undefined") {
        const charset = inferCharsetFromMimeType(mimeType) || "utf-8";
        return new TextDecoder(charset, { fatal: false }).decode(bytes);
      }

      let plain = "";
      for (let i = 0; i < bytes.length; i += 1) {
        plain += String.fromCharCode(bytes[i]);
      }
      return plain;
    } catch (error) {
      return base64Text;
    }
  }

  function isTextLikeMimeType(mimeType) {
    const mime = String(mimeType || "").toLowerCase();
    if (!mime) {
      return true;
    }
    return (
      mime.indexOf("json") !== -1 ||
      mime.indexOf("xml") !== -1 ||
      mime.indexOf("javascript") !== -1 ||
      mime.indexOf("html") !== -1 ||
      mime.indexOf("text/") !== -1 ||
      mime.indexOf("x-www-form-urlencoded") !== -1
    );
  }

  function inferCharsetFromMimeType(mimeType) {
    const text = String(mimeType || "").toLowerCase();
    const match = text.match(/charset\s*=\s*([^\s;]+)/i);
    return match ? match[1].trim() : "";
  }

  function inferHarRequestType(entry, responseContentType, url) {
    const raw = readFirstString(entry._resourceType, entry._resourceTypeHint).toLowerCase();
    if (raw) {
      if (raw === "document") {
        return "main frame";
      }
      if (raw === "sub_frame" || raw === "iframe") {
        return "subframe";
      }
      if (raw === "xhr") {
        return "xmlhttprequest";
      }
      return raw;
    }

    const contentType = String(responseContentType || "").toLowerCase();
    if (contentType.indexOf("html") !== -1) {
      return "main frame";
    }
    if (contentType.indexOf("json") !== -1) {
      return "xmlhttprequest";
    }

    const parsed = safeParseUrl(url);
    const path = parsed ? parsed.pathname.toLowerCase() : "";
    if (path && /\.json($|\?)/.test(path)) {
      return "xmlhttprequest";
    }
    return "other";
  }

  function inferHarInitiator(entry, req, pageUrl) {
    const initiator = entry._initiator && typeof entry._initiator === "object" ? entry._initiator : {};
    const fromInitiator = readFirstString(initiator.url, initiator.stack);
    if (fromInitiator) {
      return fromInitiator;
    }

    if (Array.isArray(req.headers)) {
      const refererHeader = req.headers.find(function (header) {
        return (
          header &&
          typeof header === "object" &&
          typeof header.name === "string" &&
          header.name.toLowerCase() === "referer"
        );
      });
      if (refererHeader && refererHeader.value) {
        return String(refererHeader.value);
      }
    }

    return pageUrl || "";
  }

  function inferHarError(entry, response, statusCode) {
    const directError = readFirstString(entry._error, response._error, response._failureText);
    if (directError) {
      return directError;
    }

    const statusText = readFirstString(response.statusText);
    if (!hasValidStatusCode(statusCode) && statusText && statusText.toLowerCase() !== "ok") {
      return statusText;
    }

    return "";
  }

  function inferHarFromCache(entry, response) {
    if (entry && entry.cache && typeof entry.cache === "object") {
      if (Object.keys(entry.cache).length > 0) {
        return true;
      }
    }

    const status = toNumber(response.status);
    if (status === 304) {
      return true;
    }

    return false;
  }

  function inferHarHasPayload(entry, response, content, receivedBytes, responseBodyText) {
    if (receivedBytes > 0) {
      return true;
    }

    if (typeof responseBodyText === "string" && responseBodyText.length > 0) {
      return true;
    }

    if (typeof content.text === "string" && content.text.length > 0) {
      return true;
    }

    const size = normalizeHarBytes(content.size) || normalizeHarBytes(response.bodySize);
    return size > 0;
  }

  function extractEvents(payload) {
    if (Array.isArray(payload)) {
      return payload;
    }
    if (payload && Array.isArray(payload.events)) {
      return payload.events;
    }
    if (payload && Array.isArray(payload.logEntries)) {
      return payload.logEntries;
    }
    return [];
  }

  function createIdToNameMap() {
    const map = {};
    for (let i = 0; i < arguments.length; i += 1) {
      const source = arguments[i];
      if (!source || typeof source !== "object") {
        continue;
      }
      Object.entries(source).forEach(function (entry) {
        const key = entry[0];
        const value = entry[1];
        const idFromValue = toNumber(value);
        const idFromKey = toNumber(key);
        if (Number.isFinite(idFromValue)) {
          map[idFromValue] = String(key);
        } else if (Number.isFinite(idFromKey)) {
          map[idFromKey] = String(value);
        }
      });
    }
    return map;
  }

  function normalizeEvent(event, index, maps) {
    if (!event || typeof event !== "object") {
      return null;
    }

    const time = toNumber(event.time);
    if (!Number.isFinite(time)) {
      return null;
    }

    const typeId = toNumber(event.type);
    const phaseId = toNumber(event.phase);
    const source = event.source && typeof event.source === "object" ? event.source : {};
    const sourceId = toNumber(source.id);
    const sourceTypeId = toNumber(source.type);

    return {
      index: index,
      time: time,
      typeId: typeId,
      typeName: maps.eventTypes[typeId] || "TYPE_" + String(typeId),
      phaseId: phaseId,
      phaseName: maps.phaseTypes[phaseId] || PHASE_FALLBACK[phaseId] || "PHASE_" + String(phaseId),
      sourceId: sourceId,
      sourceTypeId: sourceTypeId,
      sourceTypeName: maps.sourceTypes[sourceTypeId] || "SOURCE_" + String(sourceTypeId),
      params: event.params && typeof event.params === "object" ? event.params : {},
    };
  }

  function buildRequests(events, netErrorsMap) {
    const requestsByKey = new Map();

    events.forEach(function (event) {
      if (!Number.isFinite(event.sourceId)) {
        return;
      }

      const key = String(event.sourceTypeId) + ":" + String(event.sourceId);
      const shouldTrack = isPrimaryRequestSource(event.sourceTypeName) || event.typeName.indexOf("URL_REQUEST") !== -1;

      if (!requestsByKey.has(key)) {
        if (!shouldTrack) {
          return;
        }
        requestsByKey.set(key, createEmptyRequest(key, event));
      }

      const request = requestsByKey.get(key);
      updateRequestFromEvent(request, event, netErrorsMap);
    });

    return Array.from(requestsByKey.values())
      .map(finalizeRequest)
      .filter(function (request) {
        return Boolean(request.url || request.method !== "(N/A)" || request.errorText || request.responseHeaders);
      })
      .sort(function (a, b) {
        return b.startTime - a.startTime;
      });
  }

  function createEmptyRequest(key, event) {
    return {
      key: key,
      sourceId: event.sourceId,
      sourceTypeName: event.sourceTypeName,
      startTime: event.time,
      endTime: event.time,
      eventCount: 0,
      visibleEventCount: 0,
      url: "",
      host: "(sin host)",
      path: "(sin path)",
      method: "",
      statusCode: null,
      errorText: "",
      requestType: "other",
      initiator: "",
      mainOrigin: "",
      frameEntry: "",
      topFramePrimary: "",
      networkIsolationKey: "",
      siteForCookies: "",
      fromCache: false,
      sentBytes: 0,
      receivedBytes: 0,
      totalBytes: 0,
      duration: 0,
      requestHeaders: "",
      requestBodyMime: "",
      requestBodyText: "",
      responseHeaders: "",
      responseContentType: "",
      responseBodyEncoding: "",
      responseBodyText: "",
      redirectLocations: [],
      hasPayload: false,
      timeline: [],
      eventSamples: [],
      endpointKey: "",
      endpointLabel: "",
      resourceType: "other",
      registrableDomain: "",
      tabId: "1",
      frameId: "0",
      sourceLabel: "network",
      searchBlob: "",
      tabGroupKey: "",
    };
  }

  function updateRequestFromEvent(request, event, netErrorsMap) {
    request.eventCount += 1;
    if (isTimelineRelevant(event.typeName)) {
      request.visibleEventCount += 1;
    }

    if (event.time < request.startTime) {
      request.startTime = event.time;
    }
    if (event.time > request.endTime) {
      request.endTime = event.time;
    }

    const params = event.params;
    const url = readFirstString(params.url, params.uri, params.original_url);
    if (!request.url && url) {
      request.url = url;
    }

    const method = readFirstString(params.method, params.request_method);
    if (!request.method && method) {
      request.method = method.toUpperCase();
    }

    const directStatus = readFirstNumber(params.response_code, params.status_code, params.http_status);
    if (!hasValidStatusCode(request.statusCode) && hasValidStatusCode(directStatus)) {
      request.statusCode = directStatus;
    }

    const requestType = normalizeRequestType(readFirstString(params.request_type));
    if (requestType) {
      request.requestType = requestType;
    }

    const initiator = readFirstString(params.initiator);
    if (initiator) {
      request.initiator = initiator;
    }

    if (typeof params.network_isolation_key === "string" && params.network_isolation_key.trim()) {
      request.networkIsolationKey = params.network_isolation_key.trim();
    }

    if (typeof params.site_for_cookies === "string" && params.site_for_cookies.trim()) {
      request.siteForCookies = params.site_for_cookies.trim();
    }

    if (typeof params.frame_entry === "string" && params.frame_entry.trim()) {
      request.frameEntry = params.frame_entry.trim();
    }

    if (typeof params.top_frame_primary === "string" && params.top_frame_primary.trim()) {
      request.topFramePrimary = params.top_frame_primary.trim();
    }

    if (params.was_cached === true || event.typeName.indexOf("CACHE") !== -1) {
      request.fromCache = true;
    }

    const netError = readFirstNumber(params.net_error, params.error);
    if (Number.isFinite(netError) && netError < 0 && netError !== -1) {
      const netErrorName = netErrorsMap && netErrorsMap[netError] ? " (" + netErrorsMap[netError] + ")" : "";
      const eventError = readFirstString(params.net_error_string);
      const eventText = eventError ? " (" + eventError + ")" : "";
      request.errorText = "NET_ERROR " + String(netError) + eventText + netErrorName;
    }

    const headersText = normalizeHeaders(params.headers || params.request_headers || params.response_headers);

    if (headersText) {
      if (looksLikeRequestHeaderEvent(event.typeName)) {
        request.requestHeaders = headersText;
        if (!request.method) {
          request.method = parseMethodFromHeaders(headersText);
        }
      } else if (looksLikeResponseHeaderEvent(event.typeName)) {
        request.responseHeaders = headersText;
        if (!hasValidStatusCode(request.statusCode)) {
          request.statusCode = parseStatusFromHeaders(headersText);
        }
      }

      if (!request.responseContentType) {
        const ct = parseContentTypeFromHeaders(headersText);
        if (ct) {
          request.responseContentType = ct;
        }
      }
    }

    const byteCount = readFirstNumber(
      params.byte_count,
      params.bytes_read,
      params.bytes_written,
      params.encoded_data_length,
      params.sent_bytes,
      params.received_bytes,
      params.uploaded_bytes,
      params.downloaded_bytes
    );

    if (Number.isFinite(byteCount) && byteCount > 0) {
      if (isReadEventName(event.typeName)) {
        request.receivedBytes += byteCount;
      } else if (isWriteEventName(event.typeName)) {
        request.sentBytes += byteCount;
      } else {
        request.totalBytes += byteCount;
      }
    }

    if (looksLikeResponseHeaderEvent(event.typeName) && request.receivedBytes > 0) {
      request.hasPayload = true;
    }

    if (event.typeName.indexOf("URL_REQUEST_REDIRECTED") !== -1) {
      const location = readFirstString(params.location);
      if (location) {
        request.redirectLocations.push(location);
      }
    }

    if (request.eventSamples.length < 30 && isTimelineRelevant(event.typeName)) {
      request.eventSamples.push({
        time: event.time,
        type: event.typeName,
        phase: event.phaseName,
        params: shallowCloneParams(params),
      });
    }

    if (request.timeline.length < 80 && isTimelineRelevant(event.typeName)) {
      request.timeline.push({
        time: event.time,
        type: event.typeName,
        phase: event.phaseName,
        detail: summarizeParams(params),
      });
    }
  }

  function finalizeRequest(request) {
    request.duration = Math.max(0, request.endTime - request.startTime);
    request.totalBytes = Math.max(request.totalBytes, request.sentBytes + request.receivedBytes);

    if (!request.method && request.requestHeaders) {
      request.method = parseMethodFromHeaders(request.requestHeaders);
    }
    if (!hasValidStatusCode(request.statusCode) && request.responseHeaders) {
      request.statusCode = parseStatusFromHeaders(request.responseHeaders);
    }
    if (!request.method) {
      request.method = "(N/A)";
    }

    if (request.url) {
      const parsed = safeParseUrl(request.url);
      if (parsed) {
        request.host = parsed.host || "(sin host)";
        request.path = (parsed.pathname || "/") + (parsed.search || "");
      } else {
        request.host = "(host inválido)";
        request.path = request.url;
      }
    }

    request.registrableDomain = getRegistrableDomain(request.host);
    request.mainOrigin = inferMainOrigin(request);

    if (!request.responseContentType && request.responseHeaders) {
      request.responseContentType = parseContentTypeFromHeaders(request.responseHeaders);
    }

    request.resourceType = inferResourceType(request);

    const normalizedPath = normalizePathForEndpoint(request.path);
    request.endpointKey = request.method + " " + request.host + normalizedPath;
    request.endpointLabel = request.method + " " + request.host + normalizedPath;

    if (!request.hasPayload) {
      request.hasPayload = inferHasPayload(request);
    }

    request.searchBlob = [
      request.url,
      request.requestHeaders,
      request.requestBodyText,
      request.responseHeaders,
      request.responseBodyText,
      request.responseContentType,
      request.errorText,
      request.resourceType,
      request.requestType,
      request.initiator,
      request.mainOrigin,
      request.timeline.map(function (item) {
        return item.detail;
      }).join("\n"),
    ].join("\n");

    return request;
  }

  function assignTabAndFrameIds(requests) {
    const tabIdByOrigin = new Map();
    const frameIdByKey = new Map();

    requests
      .slice()
      .sort(function (a, b) {
        return a.startTime - b.startTime;
      })
      .forEach(function (request) {
        const tabKey =
          request.tabGroupKey || request.mainOrigin || request.registrableDomain || request.host || "global";
        if (!tabIdByOrigin.has(tabKey)) {
          tabIdByOrigin.set(tabKey, String(stableNumericId(tabKey)));
        }
        request.tabId = tabIdByOrigin.get(tabKey);

        if (request.requestType === "subframe") {
          if (request.frameId && request.frameId !== "0") {
            return;
          }
          const frameKey = tabKey + "|" + request.host + "|" + request.path;
          if (!frameIdByKey.has(frameKey)) {
            frameIdByKey.set(frameKey, String((frameIdByKey.size + 1) + 1970));
          }
          request.frameId = frameIdByKey.get(frameKey);
        } else {
          request.frameId = "0";
        }
      });
  }

  function buildBusinessDomainCandidates(requests) {
    const counts = new Map();

    requests.forEach(function (request) {
      if (!request.registrableDomain) {
        return;
      }
      counts.set(request.registrableDomain, (counts.get(request.registrableDomain) || 0) + 1);
    });

    return Array.from(counts.entries())
      .sort(function (a, b) {
        return b[1] - a[1];
      })
      .map(function (entry) {
        return entry[0];
      })
      .slice(0, 30);
  }

  function pickDefaultBusinessDomain(requests, domains) {
    const mainFrame = requests.filter(function (request) {
      return request.requestType === "main frame" && request.registrableDomain;
    });

    if (mainFrame.length) {
      const counts = new Map();
      mainFrame.forEach(function (request) {
        counts.set(request.registrableDomain, (counts.get(request.registrableDomain) || 0) + 1);
      });
      return Array.from(counts.entries()).sort(function (a, b) {
        return b[1] - a[1];
      })[0][0];
    }

    return domains[0] || "";
  }

  function populateBusinessDomainSelect() {
    const current = dom.businessDomainSelect.value;
    const autoLabel = state.defaultBusinessDomain
      ? "Auto (" + state.defaultBusinessDomain + ")"
      : "Auto";

    dom.businessDomainSelect.innerHTML = "";

    const autoOption = document.createElement("option");
    autoOption.value = "";
    autoOption.textContent = autoLabel;
    dom.businessDomainSelect.appendChild(autoOption);

    state.businessDomains.forEach(function (domain) {
      const option = document.createElement("option");
      option.value = domain;
      option.textContent = domain;
      dom.businessDomainSelect.appendChild(option);
    });

    if (current && state.businessDomains.indexOf(current) !== -1) {
      dom.businessDomainSelect.value = current;
    }
  }

  function populateMethodFilter() {
    const current = dom.methodFilter.value;
    const methods = Array.from(
      new Set(
        state.allRequests
          .map(function (request) {
            return request.method;
          })
          .filter(function (method) {
            return method && method !== "(N/A)";
          })
      )
    ).sort(function (a, b) {
      return a.localeCompare(b);
    });

    dom.methodFilter.innerHTML = "";
    const first = document.createElement("option");
    first.value = "";
    first.textContent = "Todos";
    dom.methodFilter.appendChild(first);

    methods.forEach(function (method) {
      const option = document.createElement("option");
      option.value = method;
      option.textContent = method;
      dom.methodFilter.appendChild(option);
    });

    if (current && methods.indexOf(current) !== -1) {
      dom.methodFilter.value = current;
    }
  }

  function resetFilters() {
    dom.graphViewSelect.value = "top-level";
    dom.flowCountModeSelect.value = "exact";
    dom.methodFilter.value = "";
    dom.statusFilterInput.value = "";
    dom.onlyXhrFetch.checked = false;
    dom.hideThirdParty.checked = false;
    dom.onlyPayload.checked = false;
    dom.regexUrlInput.value = "";
    dom.regexHeadersInput.value = "";
    dom.payloadSearchInput.value = "";
    dom.payloadCaseSensitive.checked = false;
    dom.businessDomainSelect.value = "";
    state.selectedEndpointKey = "";
    state.selectedFlowKey = "";
  }

  function applyFiltersAndRender() {
    if (!state.allRequests.length) {
      renderAllEmpty();
      return;
    }

    clearMessages();

    const businessDomain = getSelectedBusinessDomain();
    const flowCountMode = getSelectedFlowCountMode();
    const statusMatcher = createStatusMatcher(dom.statusFilterInput.value.trim());

    if (statusMatcher.error) {
      showError(statusMatcher.error);
      return;
    }

    const urlRegexResult = createRegex(dom.regexUrlInput.value.trim());
    if (urlRegexResult.error) {
      showError(urlRegexResult.error);
      return;
    }

    const headersRegexResult = createRegex(dom.regexHeadersInput.value.trim());
    if (headersRegexResult.error) {
      showError(headersRegexResult.error);
      return;
    }

    const baseFiltered = state.allRequests.filter(function (request) {
      return matchesBaseFilters(request, {
        businessDomain: businessDomain,
        method: dom.methodFilter.value,
        statusMatcher: statusMatcher.matcher,
        onlyXhrFetch: dom.onlyXhrFetch.checked,
        hideThirdParty: dom.hideThirdParty.checked,
        onlyPayload: dom.onlyPayload.checked,
        urlRegex: urlRegexResult.regex,
        headersRegex: headersRegexResult.regex,
        payloadSearch: dom.payloadSearchInput.value,
        payloadCaseSensitive: dom.payloadCaseSensitive.checked,
      });
    });

    state.flowEdges = buildFlowEdges(baseFiltered, dom.graphViewSelect.value, flowCountMode);

    if (state.selectedFlowKey) {
      const selectedExists = state.flowEdges.some(function (edge) {
        return edge.key === state.selectedFlowKey;
      });
      if (!selectedExists) {
        state.selectedFlowKey = "";
      }
    }

    let filtered = applyFlowFilter(baseFiltered, state.flowEdges, state.selectedFlowKey, flowCountMode);

    if (state.selectedEndpointKey) {
      filtered = filtered.filter(function (request) {
        return request.endpointKey === state.selectedEndpointKey;
      });
    }

    state.filteredRequests = filtered;
    state.groupedEndpoints = groupEndpoints(filtered, businessDomain);
    state.navigationRows = buildNavigationRows(filtered, state.timeTickOffset);
    state.timelineRows = buildTimelineRowsFromRequests(filtered, state.timeTickOffset);

    if (
      state.selectedRequestKey &&
      !state.filteredRequests.some(function (request) {
        return request.key === state.selectedRequestKey;
      })
    ) {
      state.selectedRequestKey = "";
    }

    renderKpis(filtered);
    renderFlowMap(state.flowEdges);
    renderEndpointTable(state.groupedEndpoints);
    renderRequestTable();
    renderNavigationTable(state.navigationRows);
    renderTimelineTable(state.timelineRows);
    renderDetailPanel();

    setInfo(
      "Mostrando " +
        formatNumber(filtered.length) +
        " requests filtradas de " +
        formatNumber(state.allRequests.length) +
        "."
    );
  }

  function getSelectedBusinessDomain() {
    return dom.businessDomainSelect.value || state.defaultBusinessDomain || "";
  }

  function getSelectedFlowCountMode() {
    return dom.flowCountModeSelect.value === "endpoint" ? "endpoint" : "exact";
  }

  function matchesBaseFilters(request, filters) {
    if (filters.method && request.method !== filters.method) {
      return false;
    }

    if (!filters.statusMatcher(request)) {
      return false;
    }

    if (filters.onlyXhrFetch && !isXhrFetch(request)) {
      return false;
    }

    if (filters.hideThirdParty && !isFirstPartyRequest(request, filters.businessDomain)) {
      return false;
    }

    if (filters.onlyPayload && !request.hasPayload) {
      return false;
    }

    if (filters.urlRegex && !filters.urlRegex.test(request.url)) {
      return false;
    }

    if (filters.headersRegex) {
      const headerText = request.requestHeaders + "\n" + request.responseHeaders;
      if (!filters.headersRegex.test(headerText)) {
        return false;
      }
    }

    if (filters.payloadSearch && !matchesPayloadSearch(request, filters.payloadSearch, filters.payloadCaseSensitive)) {
      return false;
    }

    return true;
  }

  function matchesPayloadSearch(request, query, caseSensitive) {
    if (!query) {
      return true;
    }

    if (caseSensitive) {
      return request.searchBlob.indexOf(query) !== -1;
    }

    return request.searchBlob.toLowerCase().indexOf(query.toLowerCase()) !== -1;
  }

  function buildFlowEdges(requests, graphView, flowCountMode) {
    const edges = new Map();
    let currentTop = "(inicio de captura)";

    requests
      .slice()
      .sort(function (a, b) {
        return a.startTime - b.startTime;
      })
      .forEach(function (request) {
        if (!request.url) {
          return;
        }

        const currentNode = flowNodeLabel(request.url, flowCountMode);

        if (request.requestType === "main frame") {
          const destination = currentNode;
          addFlowEdge(edges, currentTop, destination, "top-level", request.startTime);
          currentTop = destination;
        } else if (graphView === "with-iframes" && request.requestType === "subframe") {
          const iframeDestination = currentNode;
          addFlowEdge(edges, currentTop || "(sin URL)", iframeDestination, "iframe", request.startTime);
        }

        if (request.redirectLocations.length) {
          request.redirectLocations.forEach(function (location) {
            addFlowEdge(
              edges,
              currentNode,
              flowNodeLabel(location, flowCountMode),
              "redirect",
              request.startTime
            );
          });
        }
      });

    return Array.from(edges.values()).sort(function (a, b) {
      return b.count - a.count || a.firstSeen - b.firstSeen;
    });
  }

  function addFlowEdge(edges, from, to, kind, time) {
    if (!to || to === "(sin URL)") {
      return;
    }

    const key = kind + "|" + from + "|" + to;
    if (!edges.has(key)) {
      edges.set(key, {
        key: key,
        from: from,
        to: to,
        kind: kind,
        count: 0,
        firstSeen: time,
      });
    }

    edges.get(key).count += 1;
  }

  function applyFlowFilter(requests, flowEdges, selectedFlowKey, flowCountMode) {
    if (!selectedFlowKey) {
      return requests;
    }

    const edge = flowEdges.find(function (row) {
      return row.key === selectedFlowKey;
    });

    if (!edge) {
      return requests;
    }

    return requests.filter(function (request) {
      if (!request.url) {
        return false;
      }
      const page = flowNodeLabel(request.url, flowCountMode);
      const matchesTo = page === edge.to;
      const matchesFrom = edge.from && edge.from !== "(inicio de captura)" && page === edge.from;
      const matchesRedirect = request.redirectLocations.some(function (location) {
        const compact = flowNodeLabel(location, flowCountMode);
        return compact === edge.to || compact === edge.from;
      });
      return matchesTo || matchesFrom || matchesRedirect;
    });
  }

  function groupEndpoints(requests, businessDomain) {
    const groups = new Map();

    requests.forEach(function (request) {
      const key = request.endpointKey;
      if (!groups.has(key)) {
        groups.set(key, {
          endpointKey: key,
          endpointLabel: request.endpointLabel,
          type: request.resourceType,
          total: 0,
          errors: 0,
          durations: [],
          firstParty: 0,
          origins: new Map(),
        });
      }

      const group = groups.get(key);
      group.total += 1;
      if (request.errorText) {
        group.errors += 1;
      }
      group.durations.push(request.duration);
      if (isFirstPartyRequest(request, businessDomain)) {
        group.firstParty += 1;
      }

      const origin = request.mainOrigin || "(desconocido)";
      group.origins.set(origin, (group.origins.get(origin) || 0) + 1);
    });

    return Array.from(groups.values())
      .map(function (group) {
        return {
          endpointKey: group.endpointKey,
          endpointLabel: group.endpointLabel,
          type: group.type,
          total: group.total,
          errors: group.errors,
          avg: average(group.durations),
          p95: percentile(group.durations, 95),
          firstPartyRatio: group.total ? (group.firstParty / group.total) * 100 : 0,
          mainOrigin: pickTopFromMap(group.origins),
        };
      })
      .sort(function (a, b) {
        return b.total - a.total || b.errors - a.errors;
      });
  }

  function buildNavigationRows(requests, timeTickOffset) {
    const rows = [];
    let currentTopPage = "(sin URL)";

    requests
      .slice()
      .sort(function (a, b) {
        return a.startTime - b.startTime;
      })
      .forEach(function (request) {
        if (!request.url) {
          return;
        }

        if (request.requestType === "main frame") {
          const destination = compactPage(request.url);
          rows.push({
            time: request.startTime,
            hora: formatClock(request.startTime, timeTickOffset),
            tab: request.tabId,
            frame: "0",
            tipo: "top-level",
            desde: currentTopPage,
            hacia: destination,
            transicion: currentTopPage === "(sin URL)" ? "start" : "link",
          });
          currentTopPage = destination;
        } else if (request.requestType === "subframe") {
          rows.push({
            time: request.startTime,
            hora: formatClock(request.startTime, timeTickOffset),
            tab: request.tabId,
            frame: request.frameId,
            tipo: "iframe (padre 0)",
            desde: currentTopPage,
            hacia: compactPage(request.url),
            transicion: "auto_subframe",
          });
        }
      });

    return rows.slice(0, 1500);
  }

  function buildTimelineRowsFromRequests(requests, timeTickOffset) {
    if (!requests.length) {
      return [];
    }

    const rows = [];
    const minTime = Math.min.apply(
      null,
      requests.map(function (request) {
        return request.startTime;
      })
    );
    const maxTime = Math.max.apply(
      null,
      requests.map(function (request) {
        return request.endTime;
      })
    );

    rows.push({
      time: minTime,
      hora: formatClock(minTime, timeTickOffset),
      tipo: "control:recording_started",
      tabFrame: "tab - / frame -",
      detalle: "recording_started",
    });

    requests.forEach(function (request) {
      request.eventSamples.slice(0, 6).forEach(function (event) {
        rows.push({
          time: event.time,
          hora: formatClock(event.time, timeTickOffset),
          tipo: event.type.toLowerCase(),
          tabFrame: "tab " + request.tabId + " / frame " + request.frameId,
          detalle: event.detail || summarizeParams(event.params),
        });
      });
    });

    rows.push({
      time: maxTime,
      hora: formatClock(maxTime, timeTickOffset),
      tipo: "control:recording_finished",
      tabFrame: "tab - / frame -",
      detalle: "recording_finished",
    });

    return rows
      .sort(function (a, b) {
        return a.time - b.time;
      })
      .slice(0, 2000);
  }

  function renderKpis(requests) {
    const list = requests;

    const duration = list.length
      ? Math.max.apply(
          null,
          list.map(function (request) {
            return request.endTime;
          })
        ) -
        Math.min.apply(
          null,
          list.map(function (request) {
            return request.startTime;
          })
        )
      : 0;

    const eventsVisible = list.reduce(function (acc, request) {
      return acc + request.visibleEventCount;
    }, 0);

    const tabs = new Set(
      list.map(function (request) {
        return request.tabId;
      })
    ).size;

    const iframes = list.filter(function (request) {
      return request.requestType === "subframe";
    }).length;

    const topPages = new Set(
      list
        .filter(function (request) {
          return request.requestType === "main frame" && request.url;
        })
        .map(function (request) {
          return compactPage(request.url);
        })
    ).size;

    const errors = list.filter(function (request) {
      return Boolean(request.errorText);
    }).length;

    const payload = list.filter(function (request) {
      return request.hasPayload;
    }).length;

    const businessDomain = getSelectedBusinessDomain();
    const thirdParty = list.filter(function (request) {
      return !isFirstPartyRequest(request, businessDomain);
    }).length;

    const cards = [
      { label: "Duración", value: formatDurationShort(duration) },
      { label: "Eventos", value: formatNumber(eventsVisible) },
      { label: "Pestañas", value: formatNumber(tabs) },
      { label: "Iframes", value: formatNumber(iframes) },
      { label: "Paginas top-level", value: formatNumber(topPages) },
      {
        label: "Requests visibles",
        value: formatNumber(list.length) + "/" + formatNumber(state.allRequests.length),
      },
      { label: "Errores visibles", value: formatNumber(errors) },
      { label: "Requests con payload", value: formatNumber(payload) },
      { label: "Third-party", value: formatNumber(thirdParty) },
    ];

    dom.kpiGrid.innerHTML = "";
    const fragment = document.createDocumentFragment();

    cards.forEach(function (card) {
      const node = document.createElement("div");
      node.className = "kpi-card";

      const label = document.createElement("p");
      label.className = "kpi-label";
      label.textContent = card.label;

      const value = document.createElement("p");
      value.className = "kpi-value";
      value.textContent = card.value;

      node.appendChild(label);
      node.appendChild(value);
      fragment.appendChild(node);
    });

    dom.kpiGrid.appendChild(fragment);
  }

  function renderFlowMap(edges) {
    dom.flowRows.innerHTML = "";
    const flowCountMode = getSelectedFlowCountMode();
    const modeText =
      flowCountMode === "endpoint"
        ? "El número central es la frecuencia por endpoint agrupado."
        : "El número central es la frecuencia de esa transición exacta.";

    if (!edges.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "Sin transiciones para los filtros activos.";
      dom.flowRows.appendChild(empty);
      dom.flowHint.textContent = "Sin selección en el grafo. " + modeText;
      return;
    }

    const selected = edges.find(function (edge) {
      return edge.key === state.selectedFlowKey;
    });

    if (selected) {
      dom.flowHint.textContent =
        "Filtrando por transición: " +
        selected.from +
        " -> " +
        selected.to +
        " (" +
        selected.count +
        "). " +
        modeText;
    } else {
      dom.flowHint.textContent = "Sin selección en el grafo. " + modeText;
    }

    const fragment = document.createDocumentFragment();

    edges.slice(0, 30).forEach(function (edge) {
      const row = document.createElement("div");
      row.className = "flow-row";

      const from = document.createElement("button");
      from.type = "button";
      from.className = "flow-node" + (state.selectedFlowKey === edge.key ? " active" : "");
      from.dataset.flow = edge.key;
      from.textContent = edge.from;

      const arrow = document.createElement("div");
      arrow.className = "flow-arrow";
      arrow.textContent = String(edge.count);

      const to = document.createElement("button");
      to.type = "button";
      to.className = "flow-node" + (state.selectedFlowKey === edge.key ? " active" : "");
      to.dataset.flow = edge.key;
      to.textContent = edge.to;

      row.appendChild(from);
      row.appendChild(arrow);
      row.appendChild(to);
      fragment.appendChild(row);
    });

    dom.flowRows.appendChild(fragment);
  }

  function renderEndpointTable(groups) {
    dom.endpointBody.innerHTML = "";

    if (!groups.length) {
      appendEmptyRow(dom.endpointBody, 8, "Sin endpoints para mostrar.");
      return;
    }

    const fragment = document.createDocumentFragment();

    groups.slice(0, 600).forEach(function (group) {
      const row = document.createElement("tr");
      row.dataset.endpoint = group.endpointKey;
      if (state.selectedEndpointKey === group.endpointKey) {
        row.classList.add("active");
      }

      row.appendChild(tdText(group.endpointLabel, "mono"));
      row.appendChild(tdText(group.type));
      row.appendChild(tdText(formatNumber(group.total)));
      row.appendChild(tdText(formatNumber(group.errors)));
      row.appendChild(tdText(formatDurationShort(group.avg)));
      row.appendChild(tdText(formatDurationShort(group.p95)));
      row.appendChild(tdText(group.firstPartyRatio.toFixed(0) + "%"));
      row.appendChild(tdText(group.mainOrigin));

      fragment.appendChild(row);
    });

    dom.endpointBody.appendChild(fragment);
  }

  function renderRequestTable() {
    dom.requestBody.innerHTML = "";

    if (!state.filteredRequests.length) {
      appendEmptyRow(dom.requestBody, 9, "No hay requests para los filtros actuales.");
      return;
    }

    const fragment = document.createDocumentFragment();

    state.filteredRequests.slice(0, 2500).forEach(function (request) {
      const row = document.createElement("tr");
      row.dataset.request = request.key;
      if (request.key === state.selectedRequestKey) {
        row.classList.add("active");
      }

      const statusText = buildStatusText(request);
      const statusClass = getStatusCssClass(request);

      row.appendChild(tdText(formatClock(request.startTime, state.timeTickOffset)));
      row.appendChild(tdText(request.sourceLabel));
      row.appendChild(tdText(request.tabId));
      row.appendChild(tdText(request.frameId));
      row.appendChild(tdText(request.method));
      row.appendChild(tdText(mapRequestTypeForUI(request.requestType)));
      row.appendChild(tdText(statusText, statusClass));
      row.appendChild(tdText(request.hasPayload ? "sí" : "no"));
      row.appendChild(tdText(compactPage(request.url), "mono"));

      fragment.appendChild(row);
    });

    dom.requestBody.appendChild(fragment);
  }

  function renderNavigationTable(rows) {
    dom.navigationBody.innerHTML = "";

    if (!rows.length) {
      appendEmptyRow(dom.navigationBody, 7, "Sin eventos de navegación detectables.");
      return;
    }

    const fragment = document.createDocumentFragment();

    rows.forEach(function (rowData) {
      const row = document.createElement("tr");
      row.appendChild(tdText(rowData.hora));
      row.appendChild(tdText(rowData.tab));
      row.appendChild(tdText(rowData.frame));
      row.appendChild(tdText(rowData.tipo));
      row.appendChild(tdText(rowData.desde, "mono"));
      row.appendChild(tdText(rowData.hacia, "mono"));
      row.appendChild(tdText(rowData.transicion));
      fragment.appendChild(row);
    });

    dom.navigationBody.appendChild(fragment);
  }

  function renderTimelineTable(rows) {
    dom.timelineBody.innerHTML = "";

    if (!rows.length) {
      appendEmptyRow(dom.timelineBody, 4, "Sin timeline para mostrar.");
      return;
    }

    const fragment = document.createDocumentFragment();

    rows.forEach(function (rowData) {
      const row = document.createElement("tr");
      row.appendChild(tdText(rowData.hora));
      row.appendChild(tdText(rowData.tipo, "mono"));
      row.appendChild(tdText(rowData.tabFrame));
      row.appendChild(tdText(rowData.detalle, "mono"));
      fragment.appendChild(row);
    });

    dom.timelineBody.appendChild(fragment);
  }

  function renderDetailPanel() {
    const selected = state.filteredRequests.find(function (request) {
      return request.key === state.selectedRequestKey;
    });

    if (!selected) {
      dom.detailPre.textContent = "Selecciona una request para ver el detalle.";
      return;
    }

    if (state.activeDetailTab === "summary") {
      dom.detailPre.textContent = buildSummaryText(selected);
      return;
    }

    if (state.activeDetailTab === "request") {
      dom.detailPre.textContent = buildRequestText(selected);
      return;
    }

    if (state.activeDetailTab === "response") {
      dom.detailPre.textContent = buildResponseText(selected);
      return;
    }

    dom.detailPre.textContent = JSON.stringify(selected.eventSamples, null, 2);
  }

  function buildSummaryText(request) {
    const sourceNote = buildPayloadAvailabilityNote(request);
    return [
      "Fuente: " + request.sourceLabel,
      "Método: " + request.method,
      "Tipo: " + mapRequestTypeForUI(request.requestType),
      "Estado: " + buildStatusText(request),
      "Duración: " + formatDurationShort(request.duration),
      "Tamaño respuesta: " + formatBytes(request.receivedBytes),
      "Content-Type: " + (request.responseContentType || "-"),
      "Response payload: " + (request.hasPayload ? "sí" : "no"),
      "Tab/Frame: " + request.tabId + "/" + request.frameId,
      "URL: " + request.url,
      "Error: " + (request.errorText || "-"),
      "Trace: requestId=" + request.sourceId,
      "",
      sourceNote,
    ].join("\n");
  }

  function buildRequestText(request) {
    const requestPayload = formatPayloadForDisplay(request.requestBodyText, request.requestBodyMime);

    return [
      request.method + " " + request.url,
      "",
      request.requestHeaders || "(sin request headers)",
      "",
      "request payload (" + (request.requestBodyMime || "-") + "):",
      requestPayload || "(sin request payload)",
      "",
      "initiator: " + (request.initiator || "-"),
      "request_type: " + request.requestType,
      "network_isolation_key: " + (request.networkIsolationKey || "-"),
      "site_for_cookies: " + (request.siteForCookies || "-"),
    ].join("\n");
  }

  function buildResponseText(request) {
    const responsePayload = formatPayloadForDisplay(request.responseBodyText, request.responseContentType);
    const payloadSection = responsePayload
      ? responsePayload
      : request.sourceLabel === "har"
        ? "(este HAR no incluye el body de response para esta request)"
        : "response payload body no está disponible de forma consistente en net-export.";

    return [
      "status: " + buildStatusText(request),
      "duration: " + formatDurationShort(request.duration),
      "bytes: sent=" + formatBytes(request.sentBytes) + " recv=" + formatBytes(request.receivedBytes),
      "",
      request.responseHeaders || "(sin response headers)",
      "",
      "response payload (" + (request.responseContentType || "-") + "):",
      payloadSection,
    ].join("\n");
  }

  function buildPayloadAvailabilityNote(request) {
    if (request.sourceLabel === "har") {
      if (request.responseBodyText) {
        return "Payload de response disponible (HAR).";
      }
      return "Este HAR no incluye el body de response para esta request.";
    }

    return "Este tipo de request no siempre expone payload de response desde APIs de extensión o net-export.";
  }

  function formatPayloadForDisplay(bodyText, mimeType) {
    const text = typeof bodyText === "string" ? bodyText : "";
    if (!text) {
      return "";
    }

    let normalized = text;
    if (looksLikeJsonPayload(text, mimeType)) {
      const pretty = tryPrettyJson(text);
      if (pretty) {
        normalized = pretty;
      }
    }

    return truncatePayload(normalized, 120000);
  }

  function looksLikeJsonPayload(text, mimeType) {
    const mime = String(mimeType || "").toLowerCase();
    if (mime.indexOf("json") !== -1) {
      return true;
    }
    const trimmed = text.trim();
    return trimmed.startsWith("{") || trimmed.startsWith("[");
  }

  function tryPrettyJson(text) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch (error) {
      return "";
    }
  }

  function truncatePayload(text, maxChars) {
    if (text.length <= maxChars) {
      return text;
    }
    return (
      text.slice(0, maxChars) +
      "\n\n--- payload truncado (" +
      formatNumber(text.length - maxChars) +
      " caracteres omitidos) ---"
    );
  }

  function tdText(value, className) {
    const td = document.createElement("td");
    td.textContent = value == null ? "" : String(value);
    if (className) {
      td.className = className;
    }
    return td;
  }

  function appendEmptyRow(tbody, colSpan, text) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = colSpan;
    cell.className = "empty";
    cell.textContent = text;
    row.appendChild(cell);
    tbody.appendChild(row);
  }

  function buildStatusText(request) {
    if (request.errorText) {
      return request.errorText;
    }
    if (hasValidStatusCode(request.statusCode)) {
      const code = Math.trunc(Number(request.statusCode));
      return (code >= 200 && code < 400 ? "ok " : "http ") + String(code);
    }
    return "-";
  }

  function getStatusCssClass(request) {
    if (request.errorText) {
      return "status-error";
    }
    const status = Number(request.statusCode);
    if (status >= 200 && status < 300) {
      return "status-ok";
    }
    if (status >= 300 && status < 400) {
      return "status-redirect";
    }
    return "";
  }

  function createStatusMatcher(query) {
    if (!query) {
      return {
        matcher: function () {
          return true;
        },
      };
    }

    const tokens = query
      .split(",")
      .map(function (item) {
        return item.trim().toLowerCase();
      })
      .filter(Boolean);

    if (!tokens.length) {
      return {
        matcher: function () {
          return true;
        },
      };
    }

    const rules = [];

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];

      if (token === "error") {
        rules.push(function (request) {
          return Boolean(request.errorText);
        });
        continue;
      }

      if (/^\dxx$/.test(token)) {
        const base = Number(token[0]) * 100;
        rules.push(function (request) {
          const status = Number(request.statusCode);
          return Number.isFinite(status) && status >= base && status < base + 100;
        });
        continue;
      }

      const rangeMatch = token.match(/^(\d{3})\s*-\s*(\d{3})$/);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const end = Number(rangeMatch[2]);
        rules.push(function (request) {
          const status = Number(request.statusCode);
          return Number.isFinite(status) && status >= start && status <= end;
        });
        continue;
      }

      const compareMatch = token.match(/^(>=|<=|>|<)\s*(\d{3})$/);
      if (compareMatch) {
        const operator = compareMatch[1];
        const value = Number(compareMatch[2]);
        rules.push(function (request) {
          const status = Number(request.statusCode);
          if (!Number.isFinite(status)) {
            return false;
          }
          if (operator === ">=") {
            return status >= value;
          }
          if (operator === "<=") {
            return status <= value;
          }
          if (operator === ">") {
            return status > value;
          }
          return status < value;
        });
        continue;
      }

      if (/^\d{3}$/.test(token)) {
        const exact = Number(token);
        rules.push(function (request) {
          return Number(request.statusCode) === exact;
        });
        continue;
      }

      return {
        error: "Filtro de código HTTP inválido: " + token,
      };
    }

    return {
      matcher: function (request) {
        for (let i = 0; i < rules.length; i += 1) {
          if (rules[i](request)) {
            return true;
          }
        }
        return false;
      },
    };
  }

  function createRegex(pattern) {
    if (!pattern) {
      return { regex: null };
    }

    try {
      return {
        regex: new RegExp(pattern),
      };
    } catch (error) {
      return {
        error: "Regex inválida: " + pattern,
      };
    }
  }

  function isXhrFetch(request) {
    const type = String(request.requestType || "").toLowerCase();
    return type.indexOf("xmlhttprequest") !== -1 || type.indexOf("fetch") !== -1;
  }

  function isFirstPartyRequest(request, businessDomain) {
    if (!businessDomain) {
      return true;
    }

    const root = getRegistrableDomain(request.host);
    return root === businessDomain;
  }

  function normalizeRequestType(type) {
    if (!type) {
      return "other";
    }

    const normalized = type.trim().toLowerCase();

    if (normalized === "main frame") {
      return "main frame";
    }
    if (normalized === "subframe") {
      return "subframe";
    }
    return normalized;
  }

  function mapRequestTypeForUI(type) {
    if (!type) {
      return "other";
    }
    if (type === "main frame") {
      return "main_frame";
    }
    if (type === "subframe") {
      return "sub_frame";
    }
    return type;
  }

  function normalizePathForEndpoint(pathWithQuery) {
    if (!pathWithQuery || pathWithQuery === "(sin path)") {
      return "/";
    }

    let parsed;
    try {
      parsed = new URL("https://dummy.local" + pathWithQuery);
    } catch (error) {
      return pathWithQuery;
    }

    const segments = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map(function (segment) {
        const normalizedMatrix = normalizeMatrixSegment(segment);
        if (normalizedMatrix) {
          segment = normalizedMatrix;
        }
        if (segment.indexOf(";") !== -1) {
          return segment.length > 70 ? segment.slice(0, 67) + "..." : segment;
        }
        if (/^\d+$/.test(segment)) {
          return ":num";
        }
        if (/^[0-9a-f]{8,}$/i.test(segment)) {
          return ":hash";
        }
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
          return ":id";
        }
        if (segment.length > 40) {
          return segment.slice(0, 22) + "*";
        }
        return segment;
      });

    const truncated = segments.slice(0, 8);
    const suffix = segments.length > truncated.length ? "/..." : "";
    return "/" + truncated.join("/") + suffix;
  }

  function normalizeMatrixSegment(segment) {
    if (segment.indexOf(";") === -1) {
      return segment;
    }

    const parts = segment.split(";").filter(Boolean);
    const base = parts[0] || "";
    const keys = parts
      .slice(1)
      .map(function (part) {
        const key = part.split("=")[0];
        return key ? key.trim() : "";
      })
      .filter(Boolean);

    if (!keys.length) {
      return base || segment;
    }

    const uniqueKeys = Array.from(new Set(keys));
    const compact = uniqueKeys.slice(0, 5).map(function (key) {
      return key + "=*";
    });
    if (uniqueKeys.length > 5) {
      compact.push("...");
    }

    return base + ";" + compact.join(";");
  }

  function inferResourceType(request) {
    const requestType = String(request.requestType || "").toLowerCase();
    if (requestType && requestType !== "other") {
      if (requestType === "main frame") {
        return "document";
      }
      if (requestType === "subframe") {
        return "sub_frame";
      }
      return requestType;
    }

    const contentType = String(request.responseContentType || "").toLowerCase();

    if (contentType.indexOf("javascript") !== -1) {
      return "script";
    }
    if (contentType.indexOf("css") !== -1) {
      return "stylesheet";
    }
    if (contentType.indexOf("image/") !== -1) {
      return "image";
    }
    if (contentType.indexOf("font") !== -1) {
      return "font";
    }
    if (contentType.indexOf("json") !== -1) {
      return "xmlhttprequest";
    }
    if (contentType.indexOf("html") !== -1) {
      return "document";
    }

    const path = request.path.toLowerCase();
    if (/\.js($|\?)/.test(path)) {
      return "script";
    }
    if (/\.css($|\?)/.test(path)) {
      return "stylesheet";
    }
    if (/\.(png|jpg|jpeg|gif|svg|webp|ico)($|\?)/.test(path)) {
      return "image";
    }
    if (/\.(woff|woff2|ttf|otf)($|\?)/.test(path)) {
      return "font";
    }

    return "other";
  }

  function inferMainOrigin(request) {
    const fromNik = extractOriginFromNetworkIsolationKey(request.networkIsolationKey);
    if (fromNik) {
      return fromNik;
    }

    const fromSite = extractHostFromSiteForCookies(request.siteForCookies);
    if (fromSite) {
      return fromSite;
    }

    const fromInitiator = extractHostFromInitiator(request.initiator);
    if (fromInitiator) {
      return fromInitiator;
    }

    return "";
  }

  function extractOriginFromNetworkIsolationKey(value) {
    if (!value || typeof value !== "string") {
      return "";
    }

    const token = value.trim().split(/\s+/)[0];
    if (!token) {
      return "";
    }

    const parsed = safeParseUrl(token);
    return parsed ? parsed.host : "";
  }

  function extractHostFromSiteForCookies(value) {
    if (!value || typeof value !== "string") {
      return "";
    }

    const match = value.match(/site=([^;\s}]+)/i);
    if (!match || !match[1] || match[1] === "null") {
      return "";
    }

    const parsed = safeParseUrl(match[1]);
    return parsed ? parsed.host : "";
  }

  function extractHostFromInitiator(value) {
    if (!value || typeof value !== "string") {
      return "";
    }

    const parsed = safeParseUrl(value);
    return parsed ? parsed.host : "";
  }

  function inferHasPayload(request) {
    if (request.receivedBytes > 0) {
      return true;
    }

    const contentType = String(request.responseContentType || "").toLowerCase();
    if (!contentType) {
      return false;
    }

    return (
      contentType.indexOf("json") !== -1 ||
      contentType.indexOf("html") !== -1 ||
      contentType.indexOf("text/") !== -1 ||
      contentType.indexOf("javascript") !== -1 ||
      contentType.indexOf("xml") !== -1
    );
  }

  function compactPage(url) {
    if (!url) {
      return "(sin URL)";
    }

    const parsed = safeParseUrl(url);
    if (!parsed) {
      return url.length > 80 ? url.slice(0, 80) + "..." : url;
    }

    const base = parsed.host + (parsed.pathname || "/");
    if (base.length <= 100) {
      return base;
    }

    return base.slice(0, 97) + "...";
  }

  function flowNodeLabel(url, flowCountMode) {
    if (flowCountMode === "endpoint") {
      return compactEndpointPage(url);
    }
    return compactPage(url);
  }

  function compactEndpointPage(url) {
    if (!url) {
      return "(sin URL)";
    }

    const parsed = safeParseUrl(url);
    if (!parsed) {
      return compactPage(url);
    }

    const normalizedPath = normalizePathForEndpoint((parsed.pathname || "/") + (parsed.search || ""));
    const label = parsed.host + normalizedPath;
    if (label.length <= 100) {
      return label;
    }
    return label.slice(0, 97) + "...";
  }

  function getRegistrableDomain(host) {
    if (!host || host.indexOf(".") === -1) {
      return host || "";
    }

    const cleaned = host.split(":")[0].toLowerCase();
    const parts = cleaned.split(".").filter(Boolean);

    if (parts.length <= 2) {
      return cleaned;
    }

    const commonSecondLevel = new Set(["co", "com", "org", "gov", "edu", "ac"]);
    const last = parts[parts.length - 1];
    const prev = parts[parts.length - 2];

    if (last.length === 2 && commonSecondLevel.has(prev) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }

    return parts.slice(-2).join(".");
  }

  function parseMethodFromHeaders(text) {
    const match = text.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT)\b/mi);
    return match ? match[1].toUpperCase() : "";
  }

  function parseStatusFromHeaders(text) {
    const match = text.match(/HTTP\/[\d.]+\s+(\d{3})/i);
    return match ? Number(match[1]) : null;
  }

  function parseContentTypeFromHeaders(text) {
    const match = text.match(/content-type\s*:\s*([^\n\r]+)/i);
    return match ? match[1].trim() : "";
  }

  function normalizeHeaders(value) {
    if (!value) {
      return "";
    }

    if (typeof value === "string") {
      return value.trim();
    }

    if (Array.isArray(value)) {
      return value
        .map(function (item) {
          return String(item).trim();
        })
        .filter(Boolean)
        .join("\n");
    }

    if (typeof value === "object") {
      const lines = [];

      const firstLine = readFirstString(value.line, value.request_line, value.response_line, value.status_line);
      if (firstLine) {
        lines.push(firstLine);
      }

      if (Array.isArray(value.headers)) {
        value.headers.forEach(function (header) {
          const line = String(header).trim();
          if (line) {
            lines.push(line);
          }
        });
      } else if (typeof value.headers === "string") {
        lines.push(value.headers.trim());
      } else if (value.headers && typeof value.headers === "object") {
        Object.entries(value.headers).forEach(function (entry) {
          lines.push(String(entry[0]) + ": " + String(entry[1]));
        });
      }

      Object.entries(value).forEach(function (entry) {
        const key = entry[0];
        const entryValue = entry[1];
        if (key === "line" || key === "request_line" || key === "response_line" || key === "status_line" || key === "headers") {
          return;
        }
        lines.push(String(key) + ": " + String(entryValue));
      });

      return lines.join("\n").trim();
    }

    return "";
  }

  function looksLikeRequestHeaderEvent(typeName) {
    return (
      typeName.indexOf("SEND_REQUEST_HEADERS") !== -1 ||
      typeName.indexOf("HTTP_TRANSACTION_SEND_REQUEST") !== -1 ||
      typeName.indexOf("HTTP_TRANSACTION_HTTP2_SEND_REQUEST_HEADERS") !== -1 ||
      typeName.indexOf("QUIC_CHROMIUM_CLIENT_STREAM_SEND_REQUEST") !== -1
    );
  }

  function looksLikeResponseHeaderEvent(typeName) {
    return (
      typeName.indexOf("READ_RESPONSE_HEADERS") !== -1 ||
      typeName.indexOf("HTTP_TRANSACTION_READ_RESPONSE") !== -1 ||
      typeName.indexOf("URL_REQUEST_REDIRECTED") !== -1
    );
  }

  function isReadEventName(name) {
    return (
      name.indexOf("READ") !== -1 ||
      name.indexOf("RECV") !== -1 ||
      name.indexOf("RECEIVED") !== -1
    );
  }

  function isWriteEventName(name) {
    return (
      name.indexOf("WRITE") !== -1 ||
      name.indexOf("SEND") !== -1 ||
      name.indexOf("SENT") !== -1
    );
  }

  function isPrimaryRequestSource(sourceTypeName) {
    if (typeof sourceTypeName !== "string") {
      return false;
    }

    return (
      sourceTypeName.indexOf("URL_REQUEST") !== -1 ||
      sourceTypeName.indexOf("WEBSOCKET") !== -1 ||
      sourceTypeName.indexOf("WEB_TRANSPORT") !== -1 ||
      sourceTypeName.indexOf("BIDIRECTIONAL_STREAM") !== -1
    );
  }

  function isTimelineRelevant(typeName) {
    return INTERESTING_TIMELINE_EVENTS.some(function (needle) {
      return typeName.indexOf(needle) !== -1;
    });
  }

  function summarizeParams(params) {
    if (!params || typeof params !== "object") {
      return "";
    }

    const preferred = [
      "url",
      "location",
      "method",
      "request_type",
      "response_code",
      "status_code",
      "net_error",
      "byte_count",
      "initiator",
    ];

    const pieces = [];
    preferred.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(params, key)) {
        pieces.push(key + "=" + String(params[key]));
      }
    });

    if (pieces.length) {
      return pieces.join(" | ");
    }

    return Object.keys(params)
      .slice(0, 5)
      .join(", ");
  }

  function shallowCloneParams(params) {
    const copy = {};
    Object.keys(params)
      .slice(0, 12)
      .forEach(function (key) {
        const value = params[key];
        if (value && typeof value === "object") {
          copy[key] = "[obj]";
        } else {
          copy[key] = value;
        }
      });
    return copy;
  }

  function hasValidStatusCode(value) {
    const num = toNumber(value);
    return Number.isFinite(num) && num >= 100 && num <= 999;
  }

  function readFirstString() {
    for (let i = 0; i < arguments.length; i += 1) {
      const value = arguments[i];
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
    return "";
  }

  function readFirstNumber() {
    for (let i = 0; i < arguments.length; i += 1) {
      const value = toNumber(arguments[i]);
      if (Number.isFinite(value)) {
        return value;
      }
    }
    return NaN;
  }

  function toNumber(value) {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : NaN;
    }

    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : NaN;
    }

    return NaN;
  }

  function safeParseUrl(value) {
    try {
      return new URL(value);
    } catch (error) {
      return null;
    }
  }

  function stableNumericId(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    }
    return 1700000000 + (hash % 100000000);
  }

  function average(values) {
    if (!values.length) {
      return 0;
    }

    const total = values.reduce(function (acc, value) {
      return acc + value;
    }, 0);

    return total / values.length;
  }

  function percentile(values, pct) {
    if (!values.length) {
      return 0;
    }

    const sorted = values.slice().sort(function (a, b) {
      return a - b;
    });

    const index = Math.ceil((pct / 100) * sorted.length) - 1;
    return sorted[Math.max(0, Math.min(sorted.length - 1, index))];
  }

  function pickTopFromMap(map) {
    if (!map.size) {
      return "(desconocido)";
    }

    return Array.from(map.entries()).sort(function (a, b) {
      return b[1] - a[1];
    })[0][0];
  }

  function formatClock(tick, timeTickOffset) {
    const tickNum = Number(tick);
    if (!Number.isFinite(tickNum)) {
      return "--:--:--";
    }

    const offset = Number(timeTickOffset);
    const absolute = Number.isFinite(offset) ? offset + tickNum : tickNum;
    const date = new Date(absolute);

    if (Number.isNaN(date.getTime())) {
      return "--:--:--";
    }

    return date.toLocaleTimeString("es-ES", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function formatDurationShort(value) {
    const ms = Number(value);
    if (!Number.isFinite(ms) || ms < 0) {
      return "0 ms";
    }

    if (ms < 1000) {
      return Math.round(ms) + " ms";
    }

    return (ms / 1000).toFixed(2) + " s";
  }

  function formatBytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) {
      return "0 B";
    }

    const units = ["B", "KB", "MB", "GB"];
    let current = value;
    let index = 0;

    while (current >= 1024 && index < units.length - 1) {
      current /= 1024;
      index += 1;
    }

    return current.toFixed(index === 0 ? 0 : current >= 100 ? 0 : 1) + " " + units[index];
  }

  function formatNumber(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return "0";
    }
    return new Intl.NumberFormat("es-ES").format(num);
  }

  function exportCsv(rows) {
    if (!rows.length) {
      showError("No hay datos filtrados para exportar.");
      return;
    }

    const headers = [
      "hora",
      "source",
      "tab",
      "frame",
      "method",
      "type",
      "status",
      "has_payload",
      "url",
      "host",
      "path",
      "duration_ms",
      "sent_bytes",
      "received_bytes",
      "total_bytes",
      "error",
      "endpoint",
      "main_origin",
      "start_time_ms",
      "end_time_ms",
      "request_headers",
      "request_body_mime",
      "request_body",
      "response_headers",
      "response_body_encoding",
      "response_body",
    ];

    const lines = rows.map(function (request) {
      return [
        formatClock(request.startTime, state.timeTickOffset),
        request.sourceLabel,
        request.tabId,
        request.frameId,
        request.method,
        mapRequestTypeForUI(request.requestType),
        buildStatusText(request),
        request.hasPayload ? "true" : "false",
        request.url,
        request.host,
        request.path,
        String(Math.round(request.duration)),
        String(Math.round(request.sentBytes)),
        String(Math.round(request.receivedBytes)),
        String(Math.round(request.totalBytes)),
        request.errorText,
        request.endpointLabel,
        request.mainOrigin,
        String(Math.round(request.startTime)),
        String(Math.round(request.endTime)),
        request.requestHeaders,
        request.requestBodyMime,
        request.requestBodyText,
        request.responseHeaders,
        request.responseBodyEncoding,
        request.responseBodyText,
      ]
        .map(escapeCsv)
        .join(",");
    });

    const csv = headers.join(",") + "\n" + lines.join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = "analisis-net-export-" + buildTimestampForFilename() + ".csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  }

  function escapeCsv(value) {
    const text = String(value == null ? "" : value);
    if (/[",\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function buildTimestampForFilename() {
    const now = new Date();
    const pad = function (value) {
      return String(value).padStart(2, "0");
    };
    return (
      now.getFullYear() +
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      "-" +
      pad(now.getHours()) +
      pad(now.getMinutes()) +
      pad(now.getSeconds())
    );
  }

  async function copyDetailText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text || "");
        setInfo("Detalle copiado al portapapeles.");
        return;
      }
    } catch (error) {
      // fallback below
    }

    const textarea = document.createElement("textarea");
    textarea.value = text || "";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
    setInfo("Detalle copiado al portapapeles.");
  }

  function clearMessages() {
    dom.errorBox.classList.add("hidden");
    dom.infoBox.classList.remove("hidden");
  }

  function setInfo(text) {
    dom.infoBox.textContent = text;
    dom.infoBox.classList.remove("hidden");
    dom.errorBox.classList.add("hidden");
  }

  function showError(text) {
    dom.errorBox.textContent = text;
    dom.errorBox.classList.remove("hidden");
    dom.infoBox.classList.add("hidden");
  }
})();
