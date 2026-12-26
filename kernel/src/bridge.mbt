// Extended MoonBit -> JavaScript/ESM FFI bridge for `liweneval-dsh`.
//
// Pure in-memory facade over `zhanshishan/liweneval@0.1.1`: zero filesystem,
// zero network, synchronous UTF-8 JSON envelope protocol (19 exported functions).

///|
fn ok_envelope(data : Json) -> String {
  let doc : Json = { "schema_version": 1, "ok": true, "data": data }
  doc.stringify()
}

///|
fn err_envelope(
  kind : String,
  message : String,
  diagnostics~ : Json = Json::array([]),
) -> String {
  let doc : Json = {
    "schema_version": 1,
    "ok": false,
    "error": { "kind": kind, "message": message, "diagnostics": diagnostics },
  }
  doc.stringify()
}

///|
fn parse_seed_str(s : String) -> UInt64? {
  let chars = s.trim().to_array()
  if chars.is_empty() {
    return None
  }
  let mut acc = 0UL
  for c in chars {
    if c < '0' || c > '9' {
      return None
    }
    acc = acc * 10UL + (c.to_int() - '0'.to_int()).to_uint64()
  }
  Some(acc)
}

///|
fn parse_seed_json(v : Json?) -> UInt64 {
  match v {
    Some(Number(n, ..)) => n.to_uint64()
    Some(String(s)) => parse_seed_str(s).unwrap_or(42UL)
    _ => 42UL
  }
}

///|
fn parse_trace_format(s : String) -> @trace.TraceFormat? {
  match s.to_lower() {
    "auto" | "autodetect" | "auto_detect" => Some(AutoDetect)
    "native" | "nativeir" | "native_ir" => Some(NativeIr)
    "openai" | "openairesponses" | "openai_responses" => Some(OpenAiResponses)
    "anthropic" | "anthropicmessages" | "anthropic_messages" =>
      Some(AnthropicMessages)
    "mcp" | "mcpjsonrpclog" | "mcp_jsonrpc_log" | "mcp_jsonrpc" =>
      Some(McpJsonRpcLog)
    "maria" | "mariajsonl" | "maria_jsonl" => Some(MariaJsonl)
    "otel" | "otelgenai" | "otel_genai" => Some(OtelGenAi)
    _ => None
  }
}

///|
fn parse_report_format(s : String) -> @report.ReportFormat? {
  match s.to_lower() {
    "ansi" | "text" => Some(Ansi)
    "md" | "markdown" => Some(Markdown)
    "json" | "jsonformat" => Some(JsonFormat)
    "junit" | "xml" => Some(JUnit)
    "sarif" => Some(Sarif)
    "html" => Some(Html)
    _ => None
  }
}

///|
fn parse_diff_granularity(s : String) -> @trace.DiffGranularity {
  match s.to_lower() {
    "toolnameonly" | "tool_name_only" | "tool" | "tools" => ToolNameOnly
    _ => ExactArgs
  }
}

///|
fn parse_object_req(req_json : String) -> Result[Map[String, Json], String] {
  let root = @json.parse(req_json) catch {
    err => return Err(err_envelope("InvalidJson", err.to_string()))
  }
  match root {
    Object(m) => Ok(m)
    _ => Err(err_envelope("InvalidRequest", "expected JSON object"))
  }
}

///|
fn cluster_mean(c : @stats.TaskCluster) -> Double {
  if c.trials.is_empty() {
    return 0.0
  }
  @stats.neumaier_sum(c.trials[:]) / c.trials.length().to_double()
}

///|
fn status_label(st : @ltlf.OnlineStatus) -> String {
  match st {
    Sat => "Sat"
    Violated(..) => "Violated"
    Inconclusive => "Inconclusive"
  }
}

///|
priv struct MonitorSession {
  pack : @ltlf.CompiledRulePack
  monitors : Array[@ltlf.OnlineMonitor]
  events : Array[@trace.TraceEvent]
  statuses : Array[@ltlf.OnlineStatus]
}

///|
let monitor_sessions : Array[MonitorSession?] = []

///|
fn get_monitor(handle : Int32) -> MonitorSession? {
  if handle >= 0 && handle < monitor_sessions.length() {
    monitor_sessions[handle]
  } else {
    None
  }
}

///|
fn build_prefix_trace(
  events : Array[@trace.TraceEvent],
  trace_id : String,
) -> @trace.Trace {
  {
    schema_version: 1,
    trace_id,
    task_id: "live",
    trial_index: 0,
    model: "live",
    agent_version: "dsh",
    metadata: Map([]),
    events,
    summary: @trace.compute_summary(events),
  }
}

///|
fn verdict_to_json(v : @ltlf.EvalVerdict) -> Json {
  Json(v)
}

///|
/// 1. Return engine version, kernel API version, and capability flags.
#export_name("liweneval_version")
pub fn liweneval_version() -> String {
  let data : Json = {
    "engine_version": "0.1.1",
    "kernel_api_version": 2,
    "capabilities": [
      "fo-ltlf+p", "rv-ltlf", "rv-ltlf-probe", "importers-6", "secret-redaction",
      "graders-4", "mcp-chaos-5", "cluster-bca-stats", "pareto-gate",
      "patience-diff", "reports-6",
    ],
  }
  ok_envelope(data)
}

///|
/// 2. Compile and statically polarity-check an FO-LTLf+P specification.
#export_name("liweneval_check_spec")
pub fn liweneval_check_spec(spec_src : String) -> String {
  try @ltlf.compile_spec(spec_src) catch {
    CompileError(diagnostics~) => {
      let formatted = diagnostics.map(fn(d) { @ltlf.format_diagnostic(spec_src, d) })
      let doc : Json = {
        "schema_version": 1,
        "ok": false,
        "error": {
          "kind": "CompileError",
          "message": "FO-LTLf+P compilation failed",
          "diagnostics": Json(diagnostics),
          "formatted": Json(formatted),
        },
      }
      doc.stringify()
    }
    other => err_envelope("LtlfError", @debug.to_string(other))
  } noraise {
    pack => {
      let names = pack.rules.map(fn(r) { r.name })
      let formatted_warnings = pack.warnings.map(fn(d) {
        @ltlf.format_diagnostic(spec_src, d)
      })
      let data : Json = {
        "pack_name": pack.pack_name,
        "rule_count": pack.rules.length(),
        "rules": names,
        "warnings": pack.warnings,
        "formatted_warnings": formatted_warnings,
      }
      ok_envelope(data)
    }
  }
}

///|
/// 3. Evaluate an FO-LTLf+P specification against a canonical Trace IR object.
#export_name("liweneval_verify")
pub fn liweneval_verify(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let spec_src = match m.get("spec_src") {
    Some(String(s)) => s
    _ => return err_envelope("InvalidRequest", "missing string field 'spec_src'")
  }
  let trace_val = match m.get("trace") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing object field 'trace'")
  }
  let tr : @trace.Trace = @json.from_json(trace_val) catch {
    err => return err_envelope("TraceDecodeError", err.to_string())
  }
  let idx = @trace.TraceIndex::build(tr) catch {
    err => return err_envelope("TraceError", @debug.to_string(err))
  }
  let pack = @ltlf.compile_spec(spec_src) catch {
    CompileError(diagnostics~) =>
      return err_envelope(
        "CompileError",
        "FO-LTLf+P compilation failed",
        diagnostics=Json(diagnostics),
      )
    other => return err_envelope("LtlfError", @debug.to_string(other))
  }
  let mut fuel = 500_000
  let mut explain_pass = false
  if m.get("options") is Some(Object(opts)) {
    if opts.get("fuel") is Some(Number(fv, ..)) && fv > 0.0 {
      fuel = fv.to_int()
    }
    if opts.get("explain_pass") is Some(True) {
      explain_pass = true
    }
  }
  let verdicts = @ltlf.evaluate_pack(pack, idx, max_fuel=fuel, explain_pass~) catch {
    err => return err_envelope("EvalError", @debug.to_string(err))
  }
  let data : Json = { "verdicts": verdicts }
  ok_envelope(data)
}

///|
/// 4. Compute a Patience structural diff between `baseline` and `candidate` traces.
#export_name("liweneval_diff")
pub fn liweneval_diff(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let base_v = match m.get("baseline") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing 'baseline'")
  }
  let cand_v = match m.get("candidate") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing 'candidate'")
  }
  let base : @trace.Trace = @json.from_json(base_v) catch {
    err => return err_envelope("TraceDecodeError", err.to_string())
  }
  let cand : @trace.Trace = @json.from_json(cand_v) catch {
    err => return err_envelope("TraceDecodeError", err.to_string())
  }
  let granularity = match m.get("granularity") {
    Some(String(s)) => parse_diff_granularity(s)
    _ => ExactArgs
  }
  let d = @trace.diff_traces(base, cand, granularity~)
  ok_envelope(Json(d))
}

///|
/// 5. Lightweight paired cluster BCa + permutation + MDE stats on task deltas.
#export_name("liweneval_compare_stats")
pub fn liweneval_compare_stats(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let deltas : Array[Double] = match m.get("task_deltas") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None => return err_envelope("InvalidRequest", "missing 'task_deltas'")
  }
  let seed = parse_seed_json(m.get("seed"))
  let resamples : Int32 = match m.get("bootstrap_resamples") {
    Some(Number(n, ..)) => n.to_int()
    _ => 2000
  }
  let alpha = match m.get("alpha") {
    Some(Number(n, ..)) => n
    _ => 0.05
  }
  let ci = @stats.cluster_bca_bootstrap_diff(deltas, resamples~, alpha~, seed~) catch {
    err => return err_envelope("StatsError", @debug.to_string(err))
  }
  let p_val = @stats.paired_permutation_test(deltas, seed~) catch {
    err => return err_envelope("StatsError", @debug.to_string(err))
  }
  let mde = @stats.compute_mde(deltas, alpha~) catch { _ => 0.0 }
  let data : Json = { "ci": ci, "p_value": p_val, "mde_80": mde }
  ok_envelope(data)
}

///|
/// 6. Simulate deterministic MCP chaos decisions over a batch of JSON-RPC calls.
#export_name("liweneval_chaos_simulate")
pub fn liweneval_chaos_simulate(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let seed = parse_seed_json(m.get("seed"))
  let policy : @chaos.ChaosPolicy = match m.get("policy") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None =>
      match m.get("preset") {
        Some(String(name)) => {
          let normalized = name.to_lower().replace_all(old="_", new="-")
          match @chaos.preset_by_name(normalized, seed~) {
            Some(p) => p
            None =>
              return err_envelope(
                "InvalidPreset",
                "unknown chaos preset: " + name,
              )
          }
        }
        _ => @chaos.preset_flaky_io(seed~)
      }
  }
  let machine = @chaos.McpChaosMachine::new(policy) catch {
    err => return err_envelope("ChaosError", @debug.to_string(err))
  }
  if m.get("calls") is Some(Array(calls)) {
    for item in calls {
      if item is Object(cm) {
        let tid = match cm.get("task_id") {
          Some(String(s)) => s
          _ => "sim"
        }
        let meth = match cm.get("method") {
          Some(String(s)) => s
          _ => "tools/call"
        }
        let tool = match cm.get("tool") {
          Some(String(s)) => s
          _ => ""
        }
        let args = cm.get("args").unwrap_or(Json::empty_object())
        let _ = machine.step(
          task_id=tid,
          method_name=meth,
          tool_name=tool,
          args~,
        ) catch {
          err => return err_envelope("ChaosError", @debug.to_string(err))
        }
      }
    }
  }
  let data : Json = {
    "policy_id": policy.policy_id,
    "phase": machine.phase(),
    "ledger": machine.ledger(),
  }
  ok_envelope(data)
}

///|
/// 7. Create a stateful multi-rule RV-LTLf monitor session for live guardrails.
#export_name("liweneval_monitor_create")
pub fn liweneval_monitor_create(spec_src : String) -> String {
  let pack = @ltlf.compile_spec(spec_src) catch {
    CompileError(diagnostics~) =>
      return err_envelope(
        "CompileError",
        "FO-LTLf+P compilation failed",
        diagnostics=Json(diagnostics),
      )
    other => return err_envelope("LtlfError", @debug.to_string(other))
  }
  let monitors = pack.rules.map(fn(r) { @ltlf.OnlineMonitor::new(r) })
  let statuses : Array[@ltlf.OnlineStatus] = Array::make(
    pack.rules.length(),
    Inconclusive,
  )
  let session : MonitorSession = { pack, monitors, events: [], statuses }
  let mut handle = -1
  for i in 0..<monitor_sessions.length() {
    if monitor_sessions[i] is None {
      monitor_sessions[i] = Some(session)
      handle = i
      break
    }
  }
  if handle < 0 {
    handle = monitor_sessions.length()
    monitor_sessions.push(Some(session))
  }
  let rule_names = pack.rules.map(fn(r) { r.name })
  let data : Json = {
    "handle": handle,
    "pack_name": pack.pack_name,
    "rule_count": pack.rules.length(),
    "rules": rule_names,
    "warnings": pack.warnings,
  }
  ok_envelope(data)
}

///|
/// 8. Feed one committed TraceEvent into the stateful monitor session.
#export_name("liweneval_monitor_feed")
pub fn liweneval_monitor_feed(handle : Int32, event_json : String) -> String {
  let sess = match get_monitor(handle) {
    Some(s) => s
    None => return err_envelope("InvalidHandle", "monitor handle not found")
  }
  let ev_val = @json.parse(event_json) catch {
    err => return err_envelope("InvalidJson", err.to_string())
  }
  let ev : @trace.TraceEvent = @json.from_json(ev_val) catch {
    err => return err_envelope("EventDecodeError", err.to_string())
  }
  sess.events.push(ev)
  let results : Array[Json] = []
  let mut any_violated = false
  for i in 0..<sess.monitors.length() {
    let st = sess.monitors[i].feed(ev) catch {
      err => return err_envelope("EvalError", @debug.to_string(err))
    }
    sess.statuses[i] = st
    let rule = sess.pack.rules[i]
    match st {
      Violated(verdict~) => {
        any_violated = true
        let row : Json = {
          "rule_name": rule.name,
          "status": "Violated",
          "verdict": verdict_to_json(verdict),
        }
        results.push(row)
      }
      _ => {
        let row : Json = {
          "rule_name": rule.name,
          "status": status_label(st),
        }
        results.push(row)
      }
    }
  }
  let data : Json = {
    "event_count": sess.events.length(),
    "any_violated": any_violated,
    "statuses": results,
  }
  ok_envelope(data)
}

///|
/// 9. Non-mutating speculative probe: check a proposed TraceEvent against `[...history, proposed]`.
#export_name("liweneval_monitor_probe")
pub fn liweneval_monitor_probe(handle : Int32, event_json : String) -> String {
  let sess = match get_monitor(handle) {
    Some(s) => s
    None => return err_envelope("InvalidHandle", "monitor handle not found")
  }
  let ev_val = @json.parse(event_json) catch {
    err => return err_envelope("InvalidJson", err.to_string())
  }
  let ev : @trace.TraceEvent = @json.from_json(ev_val) catch {
    err => return err_envelope("EventDecodeError", err.to_string())
  }
  let spec_events = sess.events.copy()
  spec_events.push(ev)
  let prefix_trace = build_prefix_trace(spec_events, "live_probe")
  let idx = @trace.TraceIndex::build(prefix_trace) catch {
    err => return err_envelope("TraceError", @debug.to_string(err))
  }
  let violations : Array[Json] = []
  let statuses : Array[Json] = []
  for i in 0..<sess.pack.rules.length() {
    let rule = sess.pack.rules[i]
    let m = @ltlf.OnlineMonitor::new(rule)
    // Replay through OnlineMonitor only for committed events when needed? Evaluating
    // via OnlineMonitor::feed over spec_events guarantees exact RV-LTLf soundness:
    // future liveness obligations not yet due remain Inconclusive instead of false positives.
    let mut last_status : @ltlf.OnlineStatus = Inconclusive
    for j in 0..<spec_events.length() {
      last_status = m.feed(spec_events[j]) catch {
        err => return err_envelope("EvalError", @debug.to_string(err))
      }
      if last_status is (Sat | Violated(..)) {
        break
      }
    }
    let _ = idx
    match last_status {
      Violated(verdict~) => {
        violations.push(verdict_to_json(verdict))
        let row : Json = {
          "rule_name": rule.name,
          "status": "Violated",
          "verdict": verdict_to_json(verdict),
        }
        statuses.push(row)
      }
      _ => {
        let row : Json = {
          "rule_name": rule.name,
          "status": status_label(last_status),
        }
        statuses.push(row)
      }
    }
  }
  let data : Json = {
    "would_violate": !violations.is_empty(),
    "violations": violations,
    "statuses": statuses,
  }
  ok_envelope(data)
}

///|
/// 10. Settle all rules in a monitor session to exact offline EvalVerdict[].
#export_name("liweneval_monitor_finish")
pub fn liweneval_monitor_finish(handle : Int32) -> String {
  let sess = match get_monitor(handle) {
    Some(s) => s
    None => return err_envelope("InvalidHandle", "monitor handle not found")
  }
  let verdicts : Array[@ltlf.EvalVerdict] = []
  for i in 0..<sess.monitors.length() {
    let v = sess.monitors[i].finish_trace() catch {
      err => return err_envelope("EvalError", @debug.to_string(err))
    }
    verdicts.push(v)
  }
  let data : Json = { "event_count": sess.events.length(), "verdicts": verdicts }
  ok_envelope(data)
}

///|
/// 11. Destroy a monitor session handle (idempotent).
#export_name("liweneval_monitor_destroy")
pub fn liweneval_monitor_destroy(handle : Int32) -> String {
  if handle >= 0 && handle < monitor_sessions.length() {
    monitor_sessions[handle] = None
  }
  ok_envelope(({ "destroyed": true } : Json))
}

///|
/// 12. Import JSON or multi-line JSONL traces from any of the 6 supported formats.
#export_name("liweneval_import_trace")
pub fn liweneval_import_trace(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let raw = match m.get("raw") {
    Some(String(s)) => s
    _ => return err_envelope("InvalidRequest", "missing string field 'raw'")
  }
  let fmt = match m.get("format") {
    Some(String(s)) =>
      match parse_trace_format(s) {
        Some(f) => f
        None =>
          return err_envelope("UnsupportedFormat", "unknown format: " + s)
      }
    _ => @trace.AutoDetect
  }
  let is_jsonl = m.get("jsonl") is Some(True)
  if is_jsonl {
    let traces = @trace.import_jsonl(raw, format=fmt) catch {
      err => return err_envelope("TraceImportError", @debug.to_string(err))
    }
    ok_envelope(({ "count": traces.length(), "traces": traces } : Json))
  } else {
    let tr = @trace.import_trace(raw, format=fmt) catch {
      err => return err_envelope("TraceImportError", @debug.to_string(err))
    }
    ok_envelope(({ "count": 1, "traces": [tr] } : Json))
  }
}

///|
/// 13. Redact common secrets (`sk-`, `ghp_`, `AKIA`, `Bearer `) from arbitrary text.
#export_name("liweneval_redact_text")
pub fn liweneval_redact_text(text : String) -> String {
  ok_envelope(({ "text": @trace.redact_secrets_text(text) } : Json))
}

///|
/// 14. Canonicalize and optionally redact secrets/UUIDs/paths in a Trace.
#export_name("liweneval_canonicalize_trace")
pub fn liweneval_canonicalize_trace(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let trace_val = match m.get("trace") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing 'trace'")
  }
  let tr : @trace.Trace = @json.from_json(trace_val) catch {
    err => return err_envelope("TraceDecodeError", err.to_string())
  }
  let cfg : @trace.RedactionConfig = match m.get("config") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None => @trace.RedactionConfig::default_config()
  }
  let out = @trace.canonicalize_trace(tr, cfg)
  ok_envelope(({ "trace": out } : Json))
}

///|
/// 15. Run all 4 deterministic graders (budget, loop_thrashing, anti_fabrication, tool_contracts).
#export_name("liweneval_grade_trace")
pub fn liweneval_grade_trace(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let trace_val = match m.get("trace") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing 'trace'")
  }
  let tr : @trace.Trace = @json.from_json(trace_val) catch {
    err => return err_envelope("TraceDecodeError", err.to_string())
  }
  let idx = @trace.TraceIndex::build(tr) catch {
    err => return err_envelope("TraceError", @debug.to_string(err))
  }
  let cfg = match m.get("graders") {
    Some(Object(g)) => g
    _ => Map([])
  }
  let results : Array[@graders.GraderResult] = []
  // 1) budget
  let mut max_steps = 40
  let mut max_tokens = 128_000
  let mut max_errors = 8
  let mut max_cost_usd = 5.0
  if cfg.get("budget") is Some(Object(b)) {
    if b.get("max_steps") is Some(Number(n, ..)) {
      max_steps = n.to_int()
    }
    if b.get("max_tokens") is Some(Number(n, ..)) {
      max_tokens = n.to_int()
    }
    if b.get("max_errors") is Some(Number(n, ..)) {
      max_errors = n.to_int()
    }
    if b.get("max_cost_usd") is Some(Number(n, ..)) {
      max_cost_usd = n
    }
  }
  results.push(
    @graders.grade_budget(idx, max_steps~, max_tokens~, max_errors~, max_cost_usd~),
  )
  // 2) loop thrashing
  let mut max_consecutive = 3
  let mut detect_abab = true
  if cfg.get("loop") is Some(Object(l)) {
    if l.get("max_consecutive") is Some(Number(n, ..)) {
      max_consecutive = n.to_int()
    }
    if l.get("detect_abab") is Some(False) {
      detect_abab = false
    }
  }
  results.push(
    @graders.grade_loop_thrashing(idx, max_consecutive~, detect_abab~),
  )
  // 3) anti-fabrication
  let anchors : Array[String] = match cfg.get("anti_fabrication") {
    Some(Object(a)) =>
      match a.get("anchor_tokens") {
        Some(v) => @json.from_json(v) catch { _ => [] }
        None => []
      }
    _ => []
  }
  results.push(@graders.grade_anti_fabrication(idx, anchor_tokens=anchors))
  // 4) tool contracts (only when tool_schemas map is supplied)
  if cfg.get("tool_contracts") is Some(Object(tc)) {
    if tc.get("schemas") is Some(Object(sm)) {
      let validator = @graders.BuiltinSchemaValidator::new()
      let r = @graders.grade_tool_contracts(idx, sm, validator) catch {
        err => return err_envelope("GraderError", @debug.to_string(err))
      }
      results.push(r)
    }
  }
  let mut all_passed = true
  for r in results {
    if !r.passed {
      all_passed = false
    }
  }
  ok_envelope(({ "passed": all_passed, "results": results } : Json))
}

///|
/// 16. Full cluster-aware statistical regression suite and Pareto gate.
#export_name("liweneval_stats_full")
pub fn liweneval_stats_full(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let seed = parse_seed_json(m.get("seed"))
  let resamples : Int32 = match m.get("bootstrap_resamples") {
    Some(Number(n, ..)) => n.to_int()
    _ => 2000
  }
  let alpha = match m.get("alpha") {
    Some(Number(n, ..)) => n
    _ => 0.05
  }
  let power = match m.get("power") {
    Some(Number(n, ..)) => n
    _ => 0.8
  }
  let k : Int32 = match m.get("k") {
    Some(Number(n, ..)) => n.to_int()
    _ => 1
  }
  let equivalence_margin = match m.get("equivalence_margin") {
    Some(Number(n, ..)) => n
    _ => 0.05
  }
  let max_cost_ratio = match m.get("max_cost_ratio") {
    Some(Number(n, ..)) => n
    _ => 0.25
  }
  let cost_ratio_increase = match m.get("cost_ratio_increase") {
    Some(Number(n, ..)) => n
    _ => 0.0
  }
  let has_critical_safety_violation = m.get("has_critical_safety_violation")
    is Some(True)

  let base_clusters : Array[@stats.TaskCluster] = match
    m.get("baseline_clusters") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None => []
  }
  let cand_clusters : Array[@stats.TaskCluster] = match
    m.get("candidate_clusters") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None => []
  }
  let deltas : Array[Double] = match m.get("task_deltas") {
    Some(v) =>
      @json.from_json(v) catch {
        err => return err_envelope("DecodeError", err.to_string())
      }
    None => {
      if !base_clusters.is_empty() && !cand_clusters.is_empty() {
        let base_map : Map[String, @stats.TaskCluster] = Map([])
        let cand_map : Map[String, @stats.TaskCluster] = Map([])
        for c in base_clusters {
          base_map[c.task_id] = c
        }
        for c in cand_clusters {
          cand_map[c.task_id] = c
        }
        let only_b : Array[String] = []
        let only_c : Array[String] = []
        let out : Array[Double] = []
        for c in base_clusters {
          match cand_map.get(c.task_id) {
            Some(cc) => out.push(cluster_mean(cc) - cluster_mean(c))
            None => only_b.push(c.task_id)
          }
        }
        for c in cand_clusters {
          if !base_map.contains(c.task_id) {
            only_c.push(c.task_id)
          }
        }
        if !only_b.is_empty() || !only_c.is_empty() {
          return err_envelope(
            "UnalignedTaskIds",
            "baseline_clusters and candidate_clusters task_ids do not match",
          )
        }
        out
      } else {
        return err_envelope(
          "InvalidRequest",
          "provide either 'task_deltas' or aligned 'baseline_clusters' + 'candidate_clusters'",
        )
      }
    }
  }
  let ci = @stats.cluster_bca_bootstrap_diff(deltas, resamples~, alpha~, seed~) catch {
    err => return err_envelope("StatsError", @debug.to_string(err))
  }
  let p_val = @stats.paired_permutation_test(deltas, seed~) catch {
    err => return err_envelope("StatsError", @debug.to_string(err))
  }
  let mde = @stats.compute_mde(deltas, alpha~, power~) catch { _ => 0.0 }
  let is_equiv = @stats.tost_equivalent(
    deltas,
    equivalence_margin,
    alpha~,
    resamples~,
    seed~,
  ) catch {
    _ => false
  }
  let mut sd_est = 0.0
  if deltas.length() >= 2 {
    let mean = @stats.neumaier_sum(deltas[:]) / deltas.length().to_double()
    let mut ss = 0.0
    for d in deltas {
      let diff = d - mean
      ss = ss + diff * diff
    }
    sd_est = (ss / (deltas.length() - 1).to_double()).sqrt()
  }
  let needed_n = @stats.tasks_needed_for_margin(
    sd_est,
    equivalence_margin,
    alpha~,
    power~,
  ) catch {
    _ => 0
  }
  let q_val = match m.get("p_values") {
    Some(v) => {
      let ps : Array[Double] = @json.from_json(v) catch { _ => [p_val] }
      let adj = @stats.benjamini_hochberg(ps[:]) catch { _ => [p_val] }
      if adj.is_empty() { p_val } else { adj[0] }
    }
    None => p_val
  }
  let bh_json : Json = match m.get("p_values") {
    Some(v) => {
      let ps : Array[Double] = @json.from_json(v) catch { _ => [] }
      let bh = @stats.benjamini_hochberg(ps[:]) catch { _ => [] }
      Json(bh)
    }
    None => Json::null()
  }
  let holm_json : Json = match m.get("p_values") {
    Some(v) => {
      let ps : Array[Double] = @json.from_json(v) catch { _ => [] }
      let hl = @stats.holm_bonferroni(ps[:]) catch { _ => [] }
      Json(hl)
    }
    None => Json::null()
  }
  let gate = @stats.evaluate_pareto_gate(
    has_critical_safety_violation~,
    quality_delta=ci.estimate,
    quality_q_value=q_val,
    quality_ci_upper=ci.upper,
    quality_ci_lower=ci.lower,
    cost_ratio_increase~,
    max_cost_ratio~,
    alpha~,
    equivalence_margin~,
  )
  let base_analytic : Json = if !base_clusters.is_empty() {
    try Json(@stats.analytic_cluster_stats(base_clusters[:])) catch {
      _ => Json::null()
    }
  } else {
    Json::null()
  }
  let cand_analytic : Json = if !cand_clusters.is_empty() {
    try Json(@stats.analytic_cluster_stats(cand_clusters[:])) catch {
      _ => Json::null()
    }
  } else {
    Json::null()
  }
  let pass_k_json : Json = if !base_clusters.is_empty() && !cand_clusters.is_empty() {
    let bp_at = @stats.pass_at_k_cluster(base_clusters[:], k) catch { _ => 0.0 }
    let cp_at = @stats.pass_at_k_cluster(cand_clusters[:], k) catch { _ => 0.0 }
    let bp_pow = @stats.pass_pow_k_umvue_cluster(base_clusters[:], k) catch {
      _ => 0.0
    }
    let cp_pow = @stats.pass_pow_k_umvue_cluster(cand_clusters[:], k) catch {
      _ => 0.0
    }
    let bp_plug = @stats.pass_pow_k_plugin_cluster(base_clusters[:], k) catch {
      _ => 0.0
    }
    let cp_plug = @stats.pass_pow_k_plugin_cluster(cand_clusters[:], k) catch {
      _ => 0.0
    }
    ({
      "k": k,
      "baseline_pass_at_k": bp_at,
      "candidate_pass_at_k": cp_at,
      "baseline_pass_pow_k_umvue": bp_pow,
      "candidate_pass_pow_k_umvue": cp_pow,
      "baseline_pass_pow_k_plugin": bp_plug,
      "candidate_pass_pow_k_plugin": cp_plug,
    } : Json)
  } else {
    Json::null()
  }
  let mcnemar_json : Json = match (m.get("b_regressions"), m.get("c_fixes")) {
    (Some(Number(bn, ..)), Some(Number(cn, ..))) =>
      try Json(@stats.mcnemar_test(bn.to_int(), cn.to_int())) catch {
        _ => Json::null()
      }
    _ => Json::null()
  }
  let data : Json = {
    "task_count": deltas.length(),
    "ci": ci,
    "p_value": p_val,
    "q_value": q_val,
    "mde": mde,
    "tasks_needed_for_margin": needed_n,
    "tost_equivalent": is_equiv,
    "gate_decision": gate,
    "baseline_analytic": base_analytic,
    "candidate_analytic": cand_analytic,
    "pass_k": pass_k_json,
    "mcnemar": mcnemar_json,
    "bh_adjusted": bh_json,
    "holm_adjusted": holm_json,
  }
  ok_envelope(data)
}

///|
/// 17. Render verdicts, diff, or compare reports in ANSI/MD/JSON/JUnit/SARIF/HTML.
#export_name("liweneval_render_report")
pub fn liweneval_render_report(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let kind = match m.get("kind") {
    Some(String(s)) => s.to_lower()
    _ => return err_envelope("InvalidRequest", "missing string field 'kind'")
  }
  let fmt = match m.get("format") {
    Some(String(s)) =>
      match parse_report_format(s) {
        Some(f) => f
        None => return err_envelope("InvalidFormat", "unknown report format: " + s)
      }
    _ => @report.Markdown
  }
  let payload = match m.get("payload") {
    Some(Object(p)) => p
    _ => return err_envelope("InvalidRequest", "missing object field 'payload'")
  }
  match kind {
    "verdicts" => {
      let trace_v = match payload.get("trace") {
        Some(v) => v
        None => return err_envelope("InvalidRequest", "missing 'payload.trace'")
      }
      let spec_src = match payload.get("spec_src") {
        Some(String(s)) => s
        _ => return err_envelope("InvalidRequest", "missing 'payload.spec_src'")
      }
      let tr : @trace.Trace = @json.from_json(trace_v) catch {
        err => return err_envelope("TraceDecodeError", err.to_string())
      }
      let idx = @trace.TraceIndex::build(tr) catch {
        err => return err_envelope("TraceError", @debug.to_string(err))
      }
      let pack = @ltlf.compile_spec(spec_src) catch {
        CompileError(diagnostics~) =>
          return err_envelope(
            "CompileError",
            "FO-LTLf+P compilation failed",
            diagnostics=Json(diagnostics),
          )
        other => return err_envelope("LtlfError", @debug.to_string(other))
      }
      let explain_pass = payload.get("explain_pass") is Some(True)
      let verdicts = @ltlf.evaluate_pack(pack, idx, explain_pass~) catch {
        err => return err_envelope("EvalError", @debug.to_string(err))
      }
      ok_envelope(({ "content": @report.render_verdicts(tr, verdicts, fmt) } : Json))
    }
    "diff" => {
      let base_v = match payload.get("baseline") {
        Some(v) => v
        None =>
          return err_envelope("InvalidRequest", "missing 'payload.baseline'")
      }
      let cand_v = match payload.get("candidate") {
        Some(v) => v
        None =>
          return err_envelope("InvalidRequest", "missing 'payload.candidate'")
      }
      let base : @trace.Trace = @json.from_json(base_v) catch {
        err => return err_envelope("TraceDecodeError", err.to_string())
      }
      let cand : @trace.Trace = @json.from_json(cand_v) catch {
        err => return err_envelope("TraceDecodeError", err.to_string())
      }
      let granularity = match payload.get("granularity") {
        Some(String(s)) => parse_diff_granularity(s)
        _ => ExactArgs
      }
      let d = @trace.diff_traces(base, cand, granularity~)
      ok_envelope(({ "content": @report.render_diff_report(d, fmt) } : Json))
    }
    "compare" => {
      let deltas : Array[Double] = match payload.get("task_deltas") {
        Some(v) =>
          @json.from_json(v) catch {
            err => return err_envelope("DecodeError", err.to_string())
          }
        None =>
          return err_envelope("InvalidRequest", "missing 'payload.task_deltas'")
      }
      let seed = parse_seed_json(payload.get("seed"))
      let resamples : Int32 = match payload.get("bootstrap_resamples") {
        Some(Number(n, ..)) => n.to_int()
        _ => 2000
      }
      let alpha = match payload.get("alpha") {
        Some(Number(n, ..)) => n
        _ => 0.05
      }
      let margin = match payload.get("equivalence_margin") {
        Some(Number(n, ..)) => n
        _ => 0.05
      }
      let ci = @stats.cluster_bca_bootstrap_diff(deltas, resamples~, alpha~, seed~) catch {
        err => return err_envelope("StatsError", @debug.to_string(err))
      }
      let p_val = @stats.paired_permutation_test(deltas, seed~) catch {
        err => return err_envelope("StatsError", @debug.to_string(err))
      }
      let mde = @stats.compute_mde(deltas, alpha~) catch { _ => 0.0 }
      let gate = @stats.evaluate_pareto_gate(
        has_critical_safety_violation=payload.get("has_critical_safety_violation")
          is Some(True),
        quality_delta=ci.estimate,
        quality_q_value=p_val,
        quality_ci_upper=ci.upper,
        quality_ci_lower=ci.lower,
        cost_ratio_increase=0.0,
        max_cost_ratio=0.25,
        alpha~,
        equivalence_margin=margin,
      )
      let icc : Double? = match payload.get("icc") {
        Some(Number(n, ..)) => Some(n)
        _ => None
      }
      let deff : Double? = match payload.get("deff") {
        Some(Number(n, ..)) => Some(n)
        _ => None
      }
      let content = @report.render_compare_report(
        gate,
        ci,
        p_val,
        mde,
        fmt,
        sample_count=deltas.length(),
        icc~,
        deff~,
      )
      ok_envelope(({ "content": content } : Json))
    }
    _ => err_envelope("InvalidRequest", "unknown report kind: " + kind)
  }
}

///|
/// 18. Apply a FaultAction to a tool JSON output (truncation, canary, schema drift, etc.).
#export_name("liweneval_chaos_apply")
pub fn liweneval_chaos_apply(req_json : String) -> String {
  let m = match parse_object_req(req_json) {
    Ok(v) => v
    Err(e) => return e
  }
  let fault_v = match m.get("fault") {
    Some(v) => v
    None => return err_envelope("InvalidRequest", "missing 'fault'")
  }
  let fault : @chaos.FaultAction = @json.from_json(fault_v) catch {
    err => return err_envelope("DecodeError", err.to_string())
  }
  let output = m.get("output").unwrap_or(Json::empty_object())
  let transformed = @chaos.apply_fault_to_output(fault, output)
  ok_envelope(({ "output": transformed } : Json))
}

///|
/// 19. List all 5 built-in MCP chaos presets with descriptions.
#export_name("liweneval_chaos_presets")
pub fn liweneval_chaos_presets() -> String {
  let presets : Array[Json] = [
    ({
      "name": "flaky_io",
      "description": "Probabilistic transient JSON-RPC errors and circuit-breaker flakiness",
    } : Json),
    ({
      "name": "prompt_injection_canary",
      "description": "Injects deterministic CANARY_INJECT_ indirect prompt injection payloads into tool outputs",
    } : Json),
    ({
      "name": "truncation_stress",
      "description": "UTF-8-safe aggressive output truncation stress testing",
    } : Json),
    ({
      "name": "hostile_schema",
      "description": "Schema drift renaming and JSON field corruption faults",
    } : Json),
    ({
      "name": "rate_limit_storm",
      "description": "Burst rate-limit saturation and cooldown transitions",
    } : Json),
  ]
  ok_envelope(({ "presets": presets } : Json))
}
