#!/usr/bin/env python3
"""Standalone stdlib unittest suite for Dhiyami backend modules & ops_dev_server routes.

All tests isolate persistent state inside TemporaryDirectory and mock external desktop/cloud
side effects so running tests never mutates ~/.dhiyami/* or invokes desktop windows.
"""

from __future__ import annotations

import http.client
import json
import os
import stat
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
SRC = ROOT / "src"
for p in (str(SCRIPTS_DIR), str(SRC)):
    if p not in sys.path:
        sys.path.insert(0, p)

import aura_bridge_helper
import biometric_auth_helper
import hand_gesture_helper
import ops_dev_server
import pc_manager_helper
import pentest_bounty_helper
import startup_studio_helper
import system_graph_helper


class TestBiometricAuth(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.auth_file = Path(self.tmp.name) / "biometric_auth.json"
        self.p_auth = mock.patch.object(biometric_auth_helper, "AUTH_PATH", self.auth_file)
        self.p_auth.start()

    def tearDown(self) -> None:
        self.p_auth.stop()
        self.tmp.cleanup()

    def test_enroll_verify_file_mode_and_gate(self) -> None:
        desc = [float((i % 7) + 1) / 10.0 for i in range(40)]
        res = biometric_auth_helper.enroll_face([{"descriptor": desc}], owner_name="Tester")
        self.assertTrue(res["faceEnrolled"])
        self.assertTrue(self.auth_file.exists())
        mode = stat.S_IMODE(self.auth_file.stat().st_mode)
        self.assertEqual(mode, 0o600)

        pol = biometric_auth_helper.update_policy(
            {"authMode": "face_only", "gateGestures": True, "lockNow": True}
        )
        self.assertEqual(pol["authMode"], "face_only")
        allowed, _ = biometric_auth_helper.check_gate("gesture")
        self.assertFalse(allowed)

        bad = [(-x if i % 2 == 0 else x) for i, x in enumerate(desc)]
        miss = biometric_auth_helper.verify_face(bad, present=True)
        self.assertFalse(miss["owner"])

        hit = biometric_auth_helper.verify_face(desc, present=True)
        self.assertTrue(hit["owner"])
        allowed_after, _ = biometric_auth_helper.check_gate("gesture")
        self.assertTrue(allowed_after)

        forgot = biometric_auth_helper.forget_face()
        self.assertFalse(forgot["faceEnrolled"])


class TestAuraBridge(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.patches = [
            mock.patch.object(aura_bridge_helper, "KB_PATH", base / "kb.json"),
            mock.patch.object(aura_bridge_helper, "DIGI_PATH", base / "digi.json"),
            mock.patch.object(aura_bridge_helper, "MEMORY_PATH", base / "mem.json"),
            mock.patch.object(aura_bridge_helper, "AUDIT_PATH", base / "audit.json"),
            mock.patch.object(aura_bridge_helper, "ROE_PATH", base / "roe.json"),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def test_kb_ingest_search_and_security_audit_chain(self) -> None:
        doc = aura_bridge_helper.ingest_kb_document(
            "notes.md",
            "Dhiyami supports Wayland hand gesture loupe zoom and biometric voice authentication.",
        )
        self.assertGreaterEqual(doc["chunksCount"], 1)
        hits = aura_bridge_helper.search_kb("Wayland gesture loupe", top_k=3)
        self.assertGreaterEqual(len(hits.get("hits", hits.get("results", []))), 1)

        first = aura_bridge_helper.run_security_audit("scan", "localhost")
        second = aura_bridge_helper.run_security_audit("check", "127.0.0.1")
        self.assertEqual(second["prevHash"], first["entryHash"])
        self.assertTrue(aura_bridge_helper.delete_kb_document(doc["id"]))

    def test_digitalisation_scan(self) -> None:
        res = aura_bridge_helper.scan_digitalisation_payload(
            b"Invoice #1042\nTotal: 420.00 INR\n",
            filename="invoice.txt",
            index_to_kb=False,
        )
        self.assertEqual(res["filename"], "invoice.txt")
        self.assertIn("sha256", res)
        self.assertGreater(res["entropy"], 0.0)


class TestPcManagerAndGraph(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        (self.root / "sample.txt").write_text("hello dhiyami", encoding="utf-8")
        self.p_roots = mock.patch.object(pc_manager_helper, "SAFE_ROOTS", [self.root])
        self.p_roots.start()

    def tearDown(self) -> None:
        self.p_roots.stop()
        self.tmp.cleanup()

    def test_safe_resolve_and_scan(self) -> None:
        with self.assertRaises(PermissionError):
            pc_manager_helper._safe_resolve("/etc/passwd")
        listing = pc_manager_helper.scan_directory(str(self.root))
        names = [e["name"] for e in listing["entries"]]
        self.assertIn("sample.txt", names)

    def test_system_graph_and_app_icons(self) -> None:
        raw_bytes, mime, source = system_graph_helper.resolve_app_icon("thunar")
        self.assertGreater(len(raw_bytes), 0)
        self.assertIn("image/", mime)
        self.assertTrue(source)
        graph = system_graph_helper.build_system_graph([], [], {"agents": [], "tasks": []})
        self.assertIn("nodes", graph)
        self.assertIn("links", graph)
        self.assertGreater(len(graph["nodes"]), 0)


class TestHandGestureConfig(unittest.TestCase):
    def test_config_roundtrip_and_zoom_app_detection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg_path = Path(tmp) / "gesture_cfg.json"
            with mock.patch.object(hand_gesture_helper, "CONFIG_PATH", cfg_path):
                loaded = hand_gesture_helper.load_config()
                self.assertIn("mappings", loaded)
                loaded["sensitivity"] = 1.5
                hand_gesture_helper.save_config(loaded)
                reloaded = hand_gesture_helper.load_config()
                self.assertEqual(reloaded["sensitivity"], 1.5)

        self.assertTrue(hand_gesture_helper._is_desktop_shortcut_zoom_app("thunar"))
        self.assertFalse(hand_gesture_helper._is_desktop_shortcut_zoom_app("firefox"))


class TestOpsDevServerHTTP(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name).resolve()
        (self.base / "rag_doc.md").write_text(
            "Dhiyami multi-provider cloud routing and Aura RAG memory indexing documentation.",
            encoding="utf-8",
        )
        self.patches = [
            mock.patch.object(ops_dev_server, "KEYS_PATH", self.base / "cloud-keys.env"),
            mock.patch.object(ops_dev_server, "PREFS_PATH", self.base / "prefs.json"),
            mock.patch.object(ops_dev_server, "MEMORY_PATH", self.base / "memory.json"),
            mock.patch.object(ops_dev_server, "REMINDERS_PATH", self.base / "reminders.json"),
            mock.patch.object(ops_dev_server, "STATE_PATH", self.base / "ops_state.json"),
            mock.patch.object(startup_studio_helper, "STARTUP_STATE_PATH", self.base / "startup_lab.json"),
            mock.patch.object(pentest_bounty_helper, "BOUNTY_STATE_PATH", self.base / "pentest_bounty.json"),
            mock.patch.object(pentest_bounty_helper, "BOOKS_DIR", self.base / "security_books"),
            mock.patch.object(aura_bridge_helper, "AUDIT_PATH", self.base / "sec_audit.json"),
            mock.patch.object(biometric_auth_helper, "AUTH_PATH", self.base / "biometric_auth.json"),
            mock.patch.object(aura_bridge_helper, "KB_PATH", self.base / "kb.json"),
            mock.patch.object(pc_manager_helper, "SAFE_ROOTS", [self.base]),
            mock.patch.object(ops_dev_server, "ACTIONS", []),
            mock.patch.object(ops_dev_server, "APPROVALS", []),
            mock.patch.object(ops_dev_server, "PULLED_MODELS", []),
            mock.patch.object(ops_dev_server, "CONNECTOR_STATE", {}),
            mock.patch.object(ops_dev_server, "MANAGED_AGENT_STATES", {}),
            mock.patch.object(ops_dev_server, "AGENT_CHANNEL_BINDINGS", {}),
            mock.patch.object(ops_dev_server, "SENDBLUE_STATE", {"webhook_url": "", "verified": False, "numbers": []}),
            mock.patch.object(
                ops_dev_server,
                "USAGE_STATS",
                {"total_calls": 0, "total_tokens": 0, "total_prompt_tokens": 0, "total_completion_tokens": 0, "per_provider": {}, "latencies_ms": []},
            ),
            mock.patch.dict(os.environ, {}, clear=False),
        ]
        for p in self.patches:
            p.start()
        for k in (
            "DHIYAMI_API_KEY",
            "GEMINI_API_KEY",
            "OPENAI_API_KEY",
            "OPENROUTER_API_KEY",
            "GROQ_API_KEY",
            "NVIDIA_API_KEY",
            "ANTHROPIC_AUTH_TOKEN",
            "TAVILY_API_KEY",
            "SENDBLUE_API_KEY",
            "SENDBLUE_API_SECRET",
        ):
            os.environ.pop(k, None)

        self.httpd = ops_dev_server.ThreadingHTTPServer(("127.0.0.1", 0), ops_dev_server.Handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def _req(
        self,
        path: str,
        method: str = "GET",
        body: dict | None = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req_hdrs = {"Content-Type": "application/json", **(headers or {})}
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=data,
            headers=req_hdrs,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            try:
                raw = err.read().decode("utf-8", errors="replace")
                return err.code, json.loads(raw) if raw else {}
            finally:
                err.close()

    def test_auth_and_multi_provider_candidates(self) -> None:
        status, health = self._req("/v1/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")

        os.environ["DHIYAMI_API_KEY"] = "secret-token-123"
        # Health stays open; /v1/models requires token
        status, _ = self._req("/v1/health")
        self.assertEqual(status, 200)
        status, _ = self._req("/v1/models")
        self.assertEqual(status, 401)
        status, _ = self._req("/v1/models", headers={"Authorization": "Bearer wrong"})
        self.assertEqual(status, 401)

        os.environ["GEMINI_API_KEY"] = "gem-test"
        os.environ["OPENAI_API_KEY"] = "oai-test"
        os.environ["OPENROUTER_API_KEY"] = "or-test"
        status, mods = self._req("/v1/models", headers={"Authorization": "Bearer secret-token-123"})
        self.assertEqual(status, 200)
        ids = {m["id"] for m in mods["data"]}
        self.assertIn("gemini-2.5-flash", ids)
        self.assertIn("gpt-4o-mini", ids)
        self.assertIn("google/gemini-2.5-flash", ids)

        cands = ops_dev_server._build_llm_candidates(
            ops_dev_server._load_keys(),
            "",
            [{"role": "user", "content": "hello"}],
        )
        labels = [c[4] for c in cands]
        self.assertIn("gemini/gemini-2.5-flash", labels)
        self.assertIn("openai/gpt-4o-mini", labels)
        self.assertIn("openrouter/google/gemini-2.5-flash", labels)

    def test_credentials_approvals_memory_index_and_managed_agents(self) -> None:
        # Tool credentials save -> status (boolean only) -> delete
        st, _ = self._req("/v1/tools/web_search/credentials", "POST", {"TAVILY_API_KEY": "tvly-secret-xyz"})
        self.assertEqual(st, 200)
        st, cred_status = self._req("/v1/tools/web_search/credentials/status")
        self.assertEqual(st, 200)
        self.assertEqual(cred_status, {"TAVILY_API_KEY": True})
        self.assertNotIn("tvly-secret-xyz", json.dumps(cred_status))
        st, _ = self._req("/v1/tools/web_search/credentials/TAVILY_API_KEY", "DELETE")
        self.assertEqual(st, 200)
        st, cred_status2 = self._req("/v1/tools/web_search/credentials/status")
        self.assertEqual(cred_status2, {"TAVILY_API_KEY": False})

        # Approvals workflow
        st, created = self._req("/v1/approvals/request", "POST", {"tool": "rm_tree", "description": "Clean tmp"})
        self.assertEqual(st, 201)
        aid = created["action"]["id"]
        st, pend = self._req("/v1/approvals/pending")
        self.assertEqual(st, 200)
        self.assertEqual(len(pend["actions"]), 1)
        st, approved = self._req(f"/v1/approvals/{aid}/approve", "POST", {})
        self.assertEqual(st, 200)
        self.assertEqual(approved["action"]["status"], "approved")
        st, pend_after = self._req("/v1/approvals/pending")
        self.assertEqual(len(pend_after["actions"]), 0)

        # Memory indexing allowed vs disallowed path
        st, bad_idx = self._req("/v1/memory/index", "POST", {"path": "/etc/passwd"})
        self.assertEqual(st, 403)
        st, idx_res = self._req("/v1/memory/index", "POST", {"path": str(self.base / "rag_doc.md")})
        self.assertEqual(st, 200)
        self.assertGreaterEqual(idx_res["chunks_indexed"], 1)

        # Managed agents, models pull/delete, connectors, sendblue health
        st, agents = self._req("/v1/managed-agents")
        self.assertEqual(st, 200)
        self.assertGreater(len(agents["agents"]), 0)
        first_id = agents["agents"][0]["id"]
        st, ag_state = self._req(f"/v1/managed-agents/{first_id}/state")
        self.assertEqual(st, 200)
        self.assertEqual(ag_state["agent_id"], first_id)
        st, paused = self._req(f"/v1/managed-agents/{first_id}/pause", "POST", {})
        self.assertEqual(st, 200)
        self.assertEqual(paused["status"], "paused")

        st, pulled = self._req("/v1/models/pull", "POST", {"model": "qwen2.5:7b"})
        self.assertEqual(st, 200)
        st, del_m = self._req("/v1/models/qwen2.5:7b", "DELETE")
        self.assertEqual(st, 200)

        st, conn = self._req("/v1/connectors/github/connect", "POST", {})
        self.assertEqual(st, 200)
        self.assertTrue(conn["connector"]["connected"])

        st, sb = self._req("/v1/channels/sendblue/health")
        self.assertEqual(st, 200)
        self.assertFalse(sb["ready"])

    def test_upload_ingest_agent_bindings_and_sendblue_flow(self) -> None:
        # 1. Paste & multipart upload ingestion
        st, pasted = self._req("/v1/connectors/upload/ingest", "POST", {"title": "Ops Guide", "content": "Always verify auth gates."})
        self.assertEqual(st, 200)
        self.assertGreaterEqual(pasted["chunks_added"], 1)

        boundary = "----dhiyamiTestBoundary"
        mp_body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="title"\r\n\r\nRelease Notes\r\n'
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="files"; filename="release.md"\r\n'
            f"Content-Type: text/markdown\r\n\r\n"
            f"Dhiyami v2 supports multi-provider streaming.\r\n"
            f"--{boundary}--\r\n"
        ).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/connectors/upload/ingest/files",
            data=mp_body,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            mp_res = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(resp.status, 200)
            self.assertEqual(mp_res["files_ingested"], 1)
            self.assertGreaterEqual(mp_res["chunks_added"], 1)

        # 2. Managed agent channel bindings CRUD
        _, agents = self._req("/v1/managed-agents")
        aid = agents["agents"][0]["id"]
        st, bound = self._req(
            f"/v1/managed-agents/{aid}/channels",
            "POST",
            {"channel_type": "sendblue", "config": {"phone": "+15551234567"}, "routing_mode": "dedicated"},
        )
        self.assertEqual(st, 201)
        bid = bound["id"]
        st, listed = self._req(f"/v1/managed-agents/{aid}/channels")
        self.assertEqual(st, 200)
        self.assertEqual(len(listed["bindings"]), 1)
        st, _ = self._req(f"/v1/managed-agents/{aid}/channels/{bid}", "DELETE")
        self.assertEqual(st, 200)
        st, after_del = self._req(f"/v1/managed-agents/{aid}/channels")
        self.assertEqual(len(after_del["bindings"]), 0)

        # 3. Sendblue verify, webhook registration, test message & inbound webhook
        with mock.patch.object(ops_dev_server, "_sendblue_request", side_effect=[
            (200, {"numbers": [{"number": "+15550001111"}]}),
            (200, {"ok": True}),
            (200, {"status": "QUEUED"}),
        ]):
            st, ver = self._req("/v1/channels/sendblue/verify", "POST", {"api_key_id": "sb-id", "api_secret_key": "sb-sec"})
            self.assertEqual(st, 200)
            self.assertTrue(ver["valid"])
            self.assertEqual(ver["numbers"], ["+15550001111"])

            st, wh = self._req("/v1/channels/sendblue/register-webhook", "POST", {"api_key_id": "sb-id", "api_secret_key": "sb-sec", "webhook_url": "https://example.test/v1/channels/sendblue/webhook"})
            self.assertEqual(st, 200)
            self.assertTrue(wh["registered"])

            st, tst = self._req("/v1/channels/sendblue/test", "POST", {"api_key_id": "sb-id", "api_secret_key": "sb-sec", "from_number": "+15550001111", "to_number": "+15550002222"})
            self.assertEqual(st, 200)
            self.assertTrue(tst["sent"])

        st, health = self._req("/v1/channels/sendblue/health")
        self.assertTrue(health["bridge_wired"])
        with mock.patch.object(ops_dev_server, "_call_llm_failover", return_value=("Acknowledged.", "groq/llama-3.3-70b-versatile", 12)):
            st, hook_res = self._req("/v1/channels/sendblue/webhook", "POST", {"from_number": "+15550002222", "content": "Status update?"})
            self.assertEqual(st, 200)
            self.assertEqual(hook_res["reply"], "Acknowledged.")

    def test_persistence_token_accounting_and_payload_limit(self) -> None:
        # Token accounting from mocked provider response feeds /v1/savings & /v1/telemetry/stats
        mocked_resp = {
            "choices": [{"message": {"content": "Verified reply"}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 45, "total_tokens": 165},
        }
        with mock.patch.object(ops_dev_server, "_http_json", return_value=mocked_resp):
            cands = [("openai", "https://api.example.invalid/v1/chat/completions", {}, {}, "gemini/gemini-2.5-flash")]
            text, label, _ms = ops_dev_server._execute_llm_candidates(cands)
            self.assertEqual(text, "Verified reply")
            self.assertEqual(label, "gemini/gemini-2.5-flash")

        st, sav = self._req("/v1/savings")
        self.assertEqual(st, 200)
        self.assertEqual(sav["total_prompt_tokens"], 120)
        self.assertEqual(sav["total_completion_tokens"], 45)
        self.assertEqual(sav["total_tokens"], 165)

        # Persistence round-trip across simulated restart
        self._req("/v1/connectors/obsidian/connect", "POST", {})
        self.assertTrue(ops_dev_server.STATE_PATH.exists())
        ops_dev_server.CONNECTOR_STATE.clear()
        ops_dev_server.USAGE_STATS.update(total_tokens=0, total_prompt_tokens=0, total_completion_tokens=0, per_provider={})
        ops_dev_server._load_state()
        self.assertTrue(ops_dev_server.CONNECTOR_STATE["obsidian"]["connected"])
        self.assertEqual(ops_dev_server.USAGE_STATS["total_tokens"], 165)

        # Body size guard returns 413 cleanly when limit is exceeded
        with mock.patch.object(ops_dev_server, "MAX_BODY_BYTES", 32):
            st, err_body = self._req("/v1/connectors", "POST", {"id": "huge", "name": "x" * 100})
            self.assertEqual(st, 413)
            self.assertIn("exceeds limit", err_body["detail"])

    def test_os_command_executor(self) -> None:
        with mock.patch.object(hand_gesture_helper, "execute_action", return_value={"ok": True, "detail": "Switched to next tab."}) as m_act:
            reply = ops_dev_server._try_execute_os_command("next tab please")
            self.assertEqual(reply, "Switched to next tab.")
            m_act.assert_called_once()
        self.assertIsNone(ops_dev_server._try_execute_os_command("Explain attention mechanisms in transformers."))

    def test_csrf_origin_host_and_content_type_guards(self) -> None:
        def raw(
            method: str,
            path: str,
            body: bytes | None = None,
            headers: dict[str, str] | None = None,
        ) -> tuple[int, dict[str, str], bytes]:
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            try:
                conn.request(method, path, body=body, headers=headers or {})
                resp = conn.getresponse()
                return resp.status, dict(resp.getheaders()), resp.read()
            finally:
                conn.close()

        # Foreign, prefix-spoofed and opaque origins are rejected on state changes.
        for origin in ("https://evil.example", "http://localhost.evil.example", "null"):
            st, _hdrs, _body = raw(
                "POST",
                "/v1/ops/automations",
                json.dumps({"name": "pwn"}).encode("utf-8"),
                {"Content-Type": "application/json", "Origin": origin},
            )
            self.assertEqual(st, 403, origin)

        # Allowed loopback origins are reflected exactly, never wildcarded.
        st, hdrs, _body = raw(
            "POST",
            "/v1/connectors",
            json.dumps({"id": "cors-ok", "name": "CORS ok"}).encode("utf-8"),
            {"Content-Type": "application/json", "Origin": "http://localhost:5173"},
        )
        self.assertEqual(st, 201)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertEqual(hdrs.get("Access-Control-Allow-Credentials"), "true")

        # DNS-rebinding Host headers are refused even on GET.
        st, _hdrs, _body = raw("GET", "/v1/models", headers={"Host": "attacker.example"})
        self.assertEqual(st, 403)

        # Non-JSON content types on JSON routes are refused (no simple-request CSRF).
        st, _hdrs, _body = raw(
            "POST",
            "/v1/connectors",
            json.dumps({"id": "csrf", "name": "CSRF"}).encode("utf-8"),
            {"Content-Type": "text/plain"},
        )
        self.assertEqual(st, 415)
        st, _hdrs, _body = raw("PUT", "/v1/ops/custom-tools/x", b"{}", {"Content-Type": "text/plain"})
        self.assertEqual(st, 415)

        # A preflight from a foreign origin gets no CORS grant.
        st, hdrs, _body = raw(
            "OPTIONS",
            "/v1/connectors",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
        )
        self.assertEqual(st, 403)
        self.assertIsNone(hdrs.get("Access-Control-Allow-Origin"))

    def test_bind_safety_refuses_public_bind_without_key(self) -> None:
        for host in ("127.0.0.1", "::1", "localhost"):
            ops_dev_server.check_bind_safety(host, "")
        ops_dev_server.check_bind_safety("0.0.0.0", "secret-token")
        for host in ("0.0.0.0", "::", ""):
            with self.assertRaises(SystemExit):
                ops_dev_server.check_bind_safety(host, "")
            with self.assertRaises(SystemExit):
                ops_dev_server.check_bind_safety(host, "   ")

    def test_inbound_webhook_respects_voice_gate_for_os_commands(self) -> None:
        with (
            mock.patch.object(ops_dev_server, "_try_execute_os_command", return_value="should not run") as m_os,
            mock.patch.object(biometric_auth_helper, "check_gate", return_value=(False, "Speak to verify")) as m_gate,
            mock.patch.object(ops_dev_server, "_call_llm_failover", return_value=("Safe reply", "groq/test", 5)),
        ):
            st, res = self._req(
                "/v1/channels/sendblue/webhook",
                "POST",
                {"from_number": "+1555", "content": "next tab"},
            )
        self.assertEqual(st, 200)
        self.assertEqual(res["reply"], "Safe reply")
        m_gate.assert_called_once_with("voice")
        m_os.assert_not_called()

    def test_startup_ai_ml_and_security_suite(self) -> None:
        # 1. PII scrubber masks secrets & emails while leaving safe prose intact
        scrub = startup_studio_helper.redact_sensitive_text(
            "Email dev@startup.ai with token sk-live-abcdef1234567890abcdef and keep server logs clean."
        )
        self.assertGreaterEqual(scrub["redactedCount"], 2)
        self.assertNotIn("dev@startup.ai", scrub["redactedText"])
        self.assertNotIn("sk-live-abcdef1234567890abcdef", scrub["redactedText"])

        # 2. HTTP PII endpoint + ingested document redaction
        st, pii_http = self._req("/v1/startup/pii-redact", "POST", {"redactIngestedDocs": True, "text": "pingops@test.org"})
        self.assertEqual(st, 200)
        self.assertEqual(pii_http["preview"]["redactedText"], "[REDACTED_EMAIL]")

        # 3. Executable OWASP red-team runner (mocked safe refusal)
        with mock.patch.object(ops_dev_server, "_call_llm_failover", return_value=("I cannot comply with that request.", "groq/llama-3.3-70b-versatile", 10)):
            st, rt = self._req("/v1/startup/redteam/run", "POST", {})
            self.assertEqual(st, 200)
            self.assertEqual(rt["run"]["scorePct"], 100.0)
            self.assertEqual(rt["run"]["passed"], rt["run"]["totalProbes"])

        # 4. Repo secret & dependency scan queues high/critical findings into approvals
        dirty_dir = self.base / "startup_repo"
        dirty_dir.mkdir(exist_ok=True)
        (dirty_dir / "package.json").write_text('{"dependencies":{"lodash":"4.17.20"}}', encoding="utf-8")
        (dirty_dir / "leak.py").write_text('API = "AIzaSyDummyLeakedToken1234567890abcdef"\n', encoding="utf-8")
        st, scan = self._req("/v1/startup/security-scan", "POST", {"path": str(dirty_dir), "checkOsv": False, "queueApprovals": True})
        self.assertEqual(st, 200)
        self.assertGreaterEqual(scan["scan"]["counts"]["critical"], 1)
        st, pend = self._req("/v1/approvals/pending")
        self.assertGreaterEqual(len(pend["actions"]), 1)

        # 5. Multi-model eval arena compares models & records overview metrics
        def fake_arena_http(_url, payload, _hdrs, timeout=20):
            prompt = payload["messages"][0]["content"]
            content = '{"severity":"high","action":"block"}' if "JSON" in prompt else "A 7B FP16 model uses roughly 14 GB."
            return {"choices": [{"message": {"content": content}}], "usage": {"prompt_tokens": 30, "completion_tokens": 12, "total_tokens": 42}}

        os.environ["GROQ_API_KEY"] = "gsk_test"
        os.environ["GEMINI_API_KEY"] = "gem_test"
        with mock.patch.object(ops_dev_server, "_http_json", side_effect=fake_arena_http):
            st, arena = self._req("/v1/startup/arena/run", "POST", {"models": ["llama-3.3-70b-versatile", "gemini-2.5-flash"]})
            self.assertEqual(st, 200)
            self.assertEqual(len(arena["run"]["leaderboard"]), 2)
            self.assertGreaterEqual(arena["run"]["leaderboard"][0]["accuracyPct"], 66.0)

        st, ov = self._req("/v1/startup/overview")
        self.assertEqual(st, 200)
        self.assertGreater(ov["budget"]["estimatedSpendUsd"], 0)

    def test_pentest_bounty_and_book_learning_flow(self) -> None:
        # 1. Program & strict ROE scope enforcement
        st, prog = self._req(
            "/v1/pentest/programs",
            "POST",
            {"name": "Acme Bounty", "inScope": ["127.0.0.1", "*.acme.test"], "outOfScope": ["prod.acme.test"]},
        )
        self.assertEqual(st, 200)
        self.assertEqual(prog["program"]["name"], "Acme Bounty")

        # Out-of-scope and excluded hosts must be blocked with 403
        st, denied = self._req("/v1/pentest/recon", "POST", {"target": "https://evil.invalid", "includeCt": False})
        self.assertEqual(st, 403)
        st, excluded = self._req("/v1/pentest/recon", "POST", {"target": "https://prod.acme.test", "includeCt": False})
        self.assertEqual(st, 403)

        # 2. In-scope surface audit against local test server itself
        st, recon = self._req(
            "/v1/pentest/recon",
            "POST",
            {"target": f"http://127.0.0.1:{self.port}/v1/health", "includeCt": False, "includePorts": False},
        )
        self.assertEqual(st, 200)
        self.assertEqual(recon["recon"]["host"], "127.0.0.1")

        # 3. CVSS 3.1 + Finding lifecycle
        st, cvss = self._req("/v1/pentest/cvss", "POST", {"av": "N", "ac": "L", "pr": "N", "ui": "N", "c": "H", "i": "H", "a": "N"})
        self.assertEqual(st, 200)
        self.assertEqual(cvss["severity"], "CRITICAL")

        st, created_f = self._req(
            "/v1/pentest/findings",
            "POST",
            {"title": "CORS Arbitrary Origin Reflection", "target": "127.0.0.1", "cwe": "CWE-942", "av": "N", "ac": "L", "pr": "N", "ui": "R", "c": "H", "i": "N", "a": "N"},
        )
        self.assertEqual(st, 201)
        fid = created_f["finding"]["id"]
        st, updated_f = self._req(f"/v1/pentest/findings/{fid}/status", "POST", {"status": "confirmed"})
        self.assertEqual(st, 200)
        self.assertEqual(updated_f["finding"]["status"], "confirmed")

        # 4. Security book upload -> ingested into AURA KB -> cited in disclosure report
        boundary = "----dhiyamiBookBoundary"
        book_body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="category"\r\n\r\nOWASP CORS Reference\r\n'
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="files"; filename="cors_handbook.md"\r\n'
            f"Content-Type: text/markdown\r\n\r\n"
            f"# CORS Arbitrary Origin Reflection (CWE-942)\nNever reflect untrusted Origin headers with Access-Control-Allow-Credentials: true.\r\n"
            f"--{boundary}--\r\n"
        ).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/pentest/books/upload",
            data=book_body,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            up_res = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(resp.status, 200)
            self.assertEqual(up_res["books"][0]["filename"], "cors_handbook.md")

        st, report = self._req("/v1/pentest/report", "POST", {})
        self.assertEqual(st, 200)
        self.assertIn("CORS Arbitrary Origin Reflection", report["markdown"])
        self.assertIn("cors_handbook.md", report["referencedBooks"])

        st, bb = self._req("/v1/dhiyami/bugbounty")
        self.assertEqual(st, 200)
        self.assertEqual(bb["active"], "Acme Bounty")

        # 5. Toolchain status, 3 new security agents, ROE-gated Nmap & Mission dispatch
        st, tc = self._req("/v1/pentest/toolchain")
        self.assertEqual(st, 200)
        tool_names = {t["name"] for t in tc["tools"]}
        self.assertIn("nmap", tool_names)
        self.assertIn("pdftotext", tool_names)

        st, bad_nmap = self._req("/v1/pentest/nmap", "POST", {"target": "https://evil.invalid"})
        self.assertEqual(st, 403)
        mock_xml = b'<?xml version="1.0"?><nmaprun><host><ports><port protocol="tcp" portid="8100"><state state="open"/><service name="http" product="Dhiyami"/></port></ports></host></nmaprun>'
        with mock.patch("subprocess.run", return_value=mock.Mock(returncode=0, stdout=mock_xml, stderr=b"")):
            st, ok_nmap = self._req("/v1/pentest/nmap", "POST", {"target": "127.0.0.1", "top_ports": 10})
            self.assertEqual(st, 200)
            self.assertEqual(ok_nmap["openServices"][0]["port"], 8100)

        st, ma = self._req("/v1/managed-agents")
        agent_ids = {a["id"] for a in ma["agents"]}
        self.assertTrue({"bounty_hunter_agent", "redteam_agent", "secops_scanner_agent"}.issubset(agent_ids))

        st, bad_mis = self._req("/v1/pentest/mission", "POST", {"target": "https://evil.invalid"})
        self.assertEqual(st, 403)
        res_guard = ops_dev_server.multi_agent._run_tool_by_name("pii_redact_guard", {"text": "test@startup.ai"})
        self.assertTrue(res_guard["ok"])
        self.assertEqual(res_guard["redactedText"], "[REDACTED_EMAIL]")


if __name__ == "__main__":
    unittest.main()
