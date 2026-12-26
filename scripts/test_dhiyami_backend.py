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
import time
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
import system_operator_helper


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
            mock.patch.object(ops_dev_server.voice_clone_helper, "CLONES_PATH", self.base / "voice_clones.json"),
            mock.patch.object(ops_dev_server.voice_clone_helper, "DEMOS_DIR", self.base / "voice_demos"),
            mock.patch.object(startup_studio_helper, "STARTUP_STATE_PATH", self.base / "startup_lab.json"),
            mock.patch.object(pentest_bounty_helper, "BOUNTY_STATE_PATH", self.base / "pentest_bounty.json"),
            mock.patch.object(pentest_bounty_helper, "BOOKS_DIR", self.base / "security_books"),
            mock.patch.object(aura_bridge_helper, "AUDIT_PATH", self.base / "sec_audit.json"),
            mock.patch.object(biometric_auth_helper, "AUTH_PATH", self.base / "biometric_auth.json"),
            mock.patch.object(aura_bridge_helper, "KB_PATH", self.base / "kb.json"),
            mock.patch.object(pc_manager_helper, "SAFE_ROOTS", [self.base]),
            mock.patch.object(ops_dev_server.prod_runtime, "DB_POOL", ops_dev_server.prod_runtime.SQLitePool(self.base / "dhiyami.db")),
            mock.patch.object(ops_dev_server.prod_runtime, "JOBS", ops_dev_server.prod_runtime.BackgroundJobQueue(ops_dev_server.prod_runtime.SQLitePool(self.base / "jobs.db"))),
            mock.patch.object(ops_dev_server.prod_runtime, "FLAGS", ops_dev_server.prod_runtime.FeatureFlagStore(self.base / "flags.json")),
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
            "OLLAMA_API_KEY",
            "OLLAMA_BASE_URL",
            "EKOAHAM_API_KEY",
            "EKOAHAM_BASE_URL",
            "ANTHROPIC_AUTH_TOKEN",
            "TAVILY_API_KEY",
            "SENDBLUE_API_KEY",
            "SENDBLUE_API_SECRET",
        ):
            os.environ.pop(k, None)
        ops_dev_server._KEYS_CACHE.update(path=None, sig=None, env_sig=None, keys={})

        self.httpd = ops_dev_server.ThreadingHTTPServer(("127.0.0.1", 0), ops_dev_server.Handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        ops_dev_server.prod_runtime.DB_POOL.close_all()
        ops_dev_server.prod_runtime.JOBS.pool.close_all()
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
        os.environ["EKOAHAM_BASE_URL"] = "https://ekoaham.com/v1"
        os.environ["EKOAHAM_API_KEY"] = "eko-test"
        os.environ["OLLAMA_API_KEY"] = "oll-test"
        status, mods = self._req("/v1/models", headers={"Authorization": "Bearer secret-token-123"})
        self.assertEqual(status, 200)
        ids = {m["id"] for m in mods["data"]}
        self.assertIn("gemini-2.5-flash", ids)
        self.assertIn("gpt-4o-mini", ids)
        self.assertIn("google/gemini-2.5-flash", ids)
        self.assertIn("claude-sonnet-5-5", ids)
        self.assertIn("kimi-k3.1-pro", ids)

        cands = ops_dev_server._build_llm_candidates(
            ops_dev_server._load_keys(),
            "",
            [{"role": "user", "content": "hello"}],
        )
        labels = [c[4] for c in cands]
        self.assertIn("gemini/gemini-2.5-flash", labels)
        self.assertIn("openai/gpt-4o-mini", labels)
        self.assertIn("openrouter/google/gemini-2.5-flash", labels)
        self.assertIn("ekoaham/claude-sonnet-5-5", labels)
        self.assertIn("ollama/kimi-k3.1-pro", labels)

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

        # 6. Verify 25+ Cybersecurity/Hacking agents, 15+ AI/ML agents, 100+ Cyber tools, 50+ AI/ML tools + real execution + grouped reporting
        st_ops, ops_ag = self._req("/v1/ops/agents")
        self.assertEqual(st_ops, 200)
        cyber_agents = [a for a in ops_ag["agents"] if a.get("category") == "cyber"]
        aiml_agents = [a for a in ops_ag["agents"] if a.get("category") == "aiml"]
        self.assertGreaterEqual(len(cyber_agents), 25)
        self.assertGreaterEqual(len(aiml_agents), 15)
        self.assertTrue(all(a.get("group") for a in ops_ag["agents"]))
        self.assertGreaterEqual(ops_ag["tools_summary"]["cyber_tools"], 100)
        self.assertGreaterEqual(ops_ag["tools_summary"]["aiml_tools"], 50)

        st_tools, cat_res = self._req("/v1/ops/tools")
        self.assertEqual(st_tools, 200)
        cyber_tools = [t for t in cat_res["tools"] if t.get("category") == "cyber"]
        aiml_tools = [t for t in cat_res["tools"] if t.get("category") == "aiml"]
        self.assertGreaterEqual(len(cyber_tools), 100)
        self.assertGreaterEqual(len(aiml_tools), 50)

        # Execute ALL 105 cyber_arsenal_pack tools & ALL 56 aiml_arsenal_pack tools to prove every single one works cleanly
        from dhiyami.server import aiml_arsenal_pack, cyber_arsenal_pack
        self.assertGreaterEqual(len(cyber_arsenal_pack.NAMES), 100)
        self.assertGreaterEqual(len(aiml_arsenal_pack.NAMES), 50)
        for tn in sorted(cyber_arsenal_pack.NAMES):
            out_t = cyber_arsenal_pack.run_structured(tn, {"text": "test sample config", "path": str(ROOT / "src" / "dhiyami" / "server")})
            self.assertTrue(out_t.get("ok"), f"Cyber tool failed: {tn} -> {out_t}")
        for tn in sorted(aiml_arsenal_pack.NAMES):
            out_t = aiml_arsenal_pack.run_structured(tn, {"params_b": 8, "text": "test AI/ML sample text"})
            self.assertTrue(out_t.get("ok"), f"AI/ML tool failed: {tn} -> {out_t}")

        st_run_c, run_c = self._req("/v1/ops/specialist/run", "POST", {"name": "cors_policy_audit", "args": {"text": "allow_origins = ['*']"}})
        self.assertEqual(st_run_c, 200)
        self.assertGreaterEqual(run_c["result"]["findings_count"], 1)
        st_run_a, run_a = self._req("/v1/ops/specialist/run", "POST", {"name": "kv_cache_memory_calc", "args": {"layers": 32, "context_length": 8192}})
        self.assertEqual(st_run_a, 200)
        self.assertGreater(run_a["result"]["total_kv_gb"], 0)

        # Verify every single built-in agent resolves to a real runnable tool
        for ag in ops_ag["agents"]:
            if ag["id"] == "custom_agent":
                continue
            pick = ops_dev_server.multi_agent._auto_tool_for_agent(ag, "Audit http://127.0.0.1:8000/v1/health for 8B QLoRA safety")
            self.assertIsNotNone(pick, f"Agent {ag['id']} had no runnable tool")

        st_grp, grps = self._req("/v1/ops/agents/groups")
        self.assertEqual(st_grp, 200)
        self.assertGreaterEqual(grps["count"], 10)

        # Launch a grouped run across Cyber & AI/ML with deterministic local tool runner (fast offline test)
        orig_llm_fn = ops_dev_server.multi_agent._LLM_FN
        ops_dev_server.multi_agent.set_llm_runner(lambda _s, _u, _m: ("LLM unavailable: test-deterministic", "error", 1))
        try:
            st_run, run_out = self._req(
                "/v1/ops/agents/group-run",
                "POST",
                {
                    "goal": "Audit 8B QLoRA serving architecture and host security posture",
                    "groups": ["Code, Secrets & Supply Chain", "Inference, MLOps, Eval & Safety"],
                    "include_synthesis": True,
                    "run_tools": True,
                },
            )
            self.assertEqual(st_run, 200)
            mid = run_out["mission"]["id"]
            self.assertGreaterEqual(len(run_out["task_ids"]), 6)

            for _ in range(60):
                _, sw = self._req("/v1/ops/agents")
                if sw["active_count"] == 0:
                    break
                time.sleep(0.1)

            st_rep, rep = self._req(f"/v1/ops/agents/report/{mid}")
            self.assertEqual(st_rep, 200)
            self.assertTrue(rep["ok"])
            self.assertGreaterEqual(rep["summary"]["tools_executed"], 6)
            self.assertGreaterEqual(rep["summary"]["groups_count"], 2)
            self.assertIn("## Cybersecurity & Ethical Hacking", rep["markdown"])
            self.assertIn("## AI / ML Engineering & Research", rep["markdown"])

            st_reps, reps = self._req("/v1/ops/agents/reports")
            self.assertEqual(st_reps, 200)
            self.assertTrue(any(r["mission_id"] == mid for r in reps["reports"]))
        finally:
            ops_dev_server.multi_agent.set_llm_runner(orig_llm_fn)

        st, bad_mis = self._req("/v1/pentest/mission", "POST", {"target": "https://evil.invalid"})
        self.assertEqual(st, 403)
        res_guard = ops_dev_server.multi_agent._run_tool_by_name("pii_redact_guard", {"text": "test@startup.ai"})
        self.assertTrue(res_guard["ok"])
        self.assertEqual(res_guard["redactedText"], "[REDACTED_EMAIL]")

    def test_openDhiyami_integration_voices_modes_and_performance(self) -> None:
        # 1. OpenDhiyami <think> tag stripping & split-chunk stream filter
        raw = "<think>internal chain of thought\nstep 2</think>\nHey! Ready whenever you are."
        self.assertEqual(ops_dev_server._thought_out(raw), "Hey! Ready whenever you are.")

        filt = ops_dev_server._ThinkStreamFilter()
        chunks = ["<thi", "nk>hidden ", "reasoning</th", "ink>Hi ", "friend!"]
        emitted = "".join(filt.feed(c) for c in chunks) + filt.flush()
        self.assertEqual(emitted, "Hi friend!")

        # 2. Accessibility / ADHD concise mode endpoint + prompt injection
        st, acc0 = self._req("/v1/dhiyami/accessibility")
        self.assertEqual(st, 200)
        self.assertFalse(acc0["adhd"])

        st, acc1 = self._req("/v1/dhiyami/accessibility", "POST", {"adhd": True})
        self.assertEqual(st, 200)
        self.assertTrue(acc1["adhd"])
        prompt_adhd = ops_dev_server._system_prompt("friend")
        self.assertIn("ACCESSIBILITY (ADHD CONCISE MODE)", prompt_adhd)
        self.assertIn("best friend", prompt_adhd.lower())
        self._req("/v1/dhiyami/accessibility", "POST", {"adhd": False})

        # 3. Companion modes (friend, girlfriend, romantic) & Natural Lady/Girl/Man voices
        profile_ids = {v["id"] for v in ops_dev_server.VOICE_PROFILES}
        for v_id in ("dhiyami", "maya", "ana", "aria", "kavya", "clean", "andrew", "arjun", "Urvashi"):
            self.assertIn(v_id, profile_ids)
        for vp in ops_dev_server.VOICE_PROFILES:
            self.assertEqual(vp["fx"], 0.0)
        mode_ids = {m["id"] for m in ops_dev_server.MODES}
        for m_id in ("friend", "girlfriend", "romantic"):
            self.assertIn(m_id, mode_ids)
            st, m_res = self._req("/v1/ops/mode", "POST", {"mode": m_id, "voice_profile": "aria"})
            self.assertEqual(st, 200)
            self.assertEqual(m_res["prefs"]["mode"], m_id)
            self.assertEqual(m_res["prefs"]["voice_profile"], "aria")

        # 4. Hands-free voice command persona & voice switches
        reply = ops_dev_server._try_execute_os_command("switch to girlfriend mode")
        self.assertIsNotNone(reply)
        self.assertIn("girlfriend", reply.lower())
        for phrase, expected in (
            ("switch to kavya voice", "kavya"),
            ("switch to girl voice", "maya"),
            ("switch to man voice", "andrew"),
            ("switch to lady voice", "aria"),
        ):
            rv = ops_dev_server._try_execute_os_command(phrase)
            self.assertIsNotNone(rv)
            self.assertIn(expected, rv.lower())

        # 4b. Automatic multilingual persona detection + hidden [[SET_MODE:...]] tag stripping
        m1, ch1 = ops_dev_server._detect_and_apply_behavior_request("aaj se meri girlfriend ki tarah pyaar se baat karo")
        self.assertTrue(ch1)
        self.assertEqual(m1, "girlfriend")
        m2, ch2 = ops_dev_server._detect_and_apply_behavior_request("behave like a strict startup investor")
        self.assertTrue(ch2)
        self.assertEqual(m2, "default")
        self.assertIn("startup investor", ops_dev_server._load_prefs().get("custom_persona", ""))
        self.assertIn("startup investor", ops_dev_server._system_prompt("default"))
        cleaned_tag = ops_dev_server._apply_persona_tags("[[SET_MODE:friend]]Sure buddy, I got your back!")
        self.assertEqual(cleaned_tag, "Sure buddy, I got your back!")
        self.assertEqual(ops_dev_server._load_prefs().get("mode"), "friend")
        m3, ch3 = ops_dev_server._detect_and_apply_behavior_request("normal assistant ban jao")
        self.assertTrue(ch3)
        self.assertEqual(m3, "default")

        # 5. Keys cache invalidation on _save_env_keys()
        ops_dev_server._save_env_keys({"CUSTOM_TEST_KEY": "alpha"})
        loaded_1 = ops_dev_server._load_keys()
        self.assertEqual(loaded_1.get("CUSTOM_TEST_KEY"), "alpha")
        ops_dev_server._save_env_keys({"CUSTOM_TEST_KEY": "beta"})
        loaded_2 = ops_dev_server._load_keys()
        self.assertEqual(loaded_2.get("CUSTOM_TEST_KEY"), "beta")

        # 6. Cross-platform OCR word locator & Neural Human TTS + offline fallback cache
        from dhiyami.server import screen_text
        coords = screen_text.find_text_target(
            [{"text": "Submit", "x": 100, "y": 200, "w": 60, "h": 24, "conf": 95}],
            "the Submit button",
        )
        self.assertEqual(coords, (130, 212))
        with mock.patch.object(ops_dev_server, "_find_edge_python", return_value="/tmp/edge-tts"), mock.patch.object(
            ops_dev_server, "_synthesize_edge_neural_mp3", return_value=b"ID3neural"
        ) as m_edge:
            ops_dev_server._SYNTH_CACHE.clear()
            s1 = ops_dev_server._synthesize_speech_audio("Hello human", "aria")
            s2 = ops_dev_server._synthesize_speech_audio("Hello human", "aria")
            self.assertEqual(s1, (b"ID3neural", "audio/mpeg"))
            self.assertEqual(s2, (b"ID3neural", "audio/mpeg"))
            self.assertEqual(m_edge.call_count, 1)
        with mock.patch.object(ops_dev_server, "_find_edge_python", return_value=None), mock.patch(
            "shutil.which", return_value="/usr/bin/espeak-ng"
        ), mock.patch("subprocess.check_output", return_value=b"RIFFdemo") as m_tts:
            ops_dev_server._SYNTH_CACHE.clear()
            w1 = ops_dev_server._synthesize_speech_audio("Hello friend", "aria")
            w2 = ops_dev_server._synthesize_speech_audio("Hello friend", "aria")
            self.assertEqual(w1, (b"RIFFdemo", "audio/wav"))
            self.assertEqual(w2, (b"RIFFdemo", "audio/wav"))
            self.assertEqual(m_tts.call_count, 1)

        # 7. Internet Voice ID catalog/activation & User Voice Demo Cloning
        vc = ops_dev_server.voice_clone_helper
        self.assertEqual(vc.infer_provider("en-US-EmmaMultilingualNeural"), "edge")
        self.assertEqual(vc.infer_provider("nova"), "openai")
        self.assertEqual(vc.infer_provider("21m00Tcm4TlvDq8ikWAM"), "elevenlabs")

        with mock.patch.object(vc, "fetch_edge_internet_voices", return_value=[]):
            st, cat = self._req("/v1/dhiyami/voices/catalog?gender=Female")
            self.assertEqual(st, 200)
            vids = {v["voiceId"] for v in cat["voices"]}
            self.assertIn("en-US-EmmaMultilingualNeural", vids)

        with mock.patch.object(vc, "synthesize_with_provider", return_value=(b"ID3emma", "audio/mpeg")):
            st, used = self._req(
                "/v1/dhiyami/voices/use-id",
                "POST",
                {"voiceId": "en-US-EmmaMultilingualNeural", "provider": "edge", "label": "Emma HD"},
            )
            self.assertEqual(st, 200)
            self.assertEqual(used["prefs"]["voice_profile"], "custom")
            self.assertEqual(used["prefs"]["custom_voice_id"], "en-US-EmmaMultilingualNeural")

        # Synthesize a real 210 Hz female sine-wave mono PCM WAV demo -> clone it!
        import io, math, struct, wave
        wav_buf = io.BytesIO()
        sr = 16000
        with wave.open(wav_buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            pcm_frames = b"".join(struct.pack("<h", int(12000 * math.sin(2 * math.pi * 210.0 * i / sr))) for i in range(sr))
            wf.writeframes(pcm_frames)
        demo_wav = wav_buf.getvalue()

        boundary = "----dhiyamiVoiceCloneTest"
        mp_body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="name"\r\n\r\nPartner Sample\r\n'
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="audio"; filename="demo.wav"\r\n'
            f"Content-Type: audio/wav\r\n\r\n"
        ).encode("utf-8") + demo_wav + f"\r\n--{boundary}--\r\n".encode("utf-8")
        req_clone = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/dhiyami/voices/clone",
            data=mp_body,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        with urllib.request.urlopen(req_clone, timeout=10) as resp:
            clone_res = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(resp.status, 201)
            rec = clone_res["clone"]
            self.assertEqual(rec["name"], "Partner Sample")
            self.assertEqual(rec["gender"], "Female")
            self.assertAlmostEqual(rec["f0Hz"], 210.0, delta=15.0)
            cid = rec["id"]

        st, clones_list = self._req("/v1/dhiyami/voices/clones")
        self.assertEqual(st, 200)
        self.assertEqual(len(clones_list["clones"]), 1)

        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/v1/dhiyami/voices/clones/{cid}/demo", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertTrue(resp.read().startswith(b"RIFF"))

        with mock.patch.object(vc, "_synthesize_edge_id", return_value=b"ID3twin"), mock.patch.object(
            vc, "_pitch_shift_mp3_clean", side_effect=lambda b, _r: b
        ):
            with urllib.request.urlopen(
                urllib.request.Request(
                    f"http://127.0.0.1:{self.port}/v1/dhiyami/speak",
                    data=json.dumps({"text": "Testing cloned voice", "profile": f"clone:{cid}"}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                ),
                timeout=5,
            ) as r:
                st_sp, sp_body = r.status, r.read()
            self.assertEqual(st_sp, 200)
            self.assertEqual(sp_body, b"ID3twin")

        st_del, _ = self._req(f"/v1/dhiyami/voices/clones/{cid}", "DELETE")
        self.assertEqual(st_del, 200)
        st, clones_after = self._req("/v1/dhiyami/voices/clones")
        self.assertEqual(len(clones_after["clones"]), 0)

    def test_production_readiness_integration_suite(self) -> None:
        from dhiyami.server import prod_runtime
        import gzip as _gzip

        # 1. Health & readiness probes
        st_live, live = self._req("/v1/health/live")
        st_rdy, rdy = self._req("/v1/health/ready")
        self.assertEqual(st_live, 200)
        self.assertEqual(st_rdy, 200)
        self.assertEqual(rdy["status"], "ready")
        self.assertTrue(rdy["db_pool"]["wal_enabled"])

        # 2. Pagination + Redis/LRU Cache + Gzip Compression + W3C traceparent
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/ops/tools?limit=15&offset=5",
            headers={"Accept-Encoding": "gzip"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(resp.headers.get("Content-Encoding"), "gzip")
            self.assertTrue((resp.headers.get("traceparent") or "").startswith("00-"))
            paged = json.loads(_gzip.decompress(resp.read()).decode("utf-8"))
            self.assertEqual(paged["count"], 15)
            self.assertGreaterEqual(paged["total"], 180)
            self.assertEqual(paged["pagination"]["offset"], 5)
            self.assertTrue(paged["pagination"]["has_more"])

        # 3. Password Hashing (Argon2id/scrypt) + Secure Cookies
        st_h, hashed = self._req("/v1/auth/password/hash", "POST", {"password": "Str0ng!DhiyamiPassword"})
        self.assertEqual(st_h, 200)
        self.assertIn("$", hashed["hash"])
        req_v = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/auth/password/verify",
            data=json.dumps({"password": "Str0ng!DhiyamiPassword", "hash": hashed["hash"]}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req_v, timeout=5) as rv:
            vj = json.loads(rv.read().decode("utf-8"))
            self.assertTrue(vj["verified"])
            sc = rv.headers.get("Set-Cookie") or ""
            self.assertIn("HttpOnly", sc)
            self.assertIn("SameSite=Strict", sc)
            self.assertIn("Secure", sc)

        # 4. Two-Factor TOTP setup + verification (RFC 6238)
        st_2fa, twofa = self._req("/v1/auth/2fa/setup", "POST", {"account": "founder@dhiyami.ai"})
        self.assertEqual(st_2fa, 200)
        self.assertIn("otpauth://totp/", twofa["otpauth_uri"])
        valid_code = prod_runtime._totp_at(twofa["secret"], int(time.time() // 30))
        st_v2, v2 = self._req("/v1/auth/2fa/verify", "POST", {"secret": twofa["secret"], "code": valid_code})
        self.assertEqual(st_v2, 200)
        self.assertTrue(v2["verified"])
        _, v2_bad = self._req("/v1/auth/2fa/verify", "POST", {"secret": twofa["secret"], "code": "000000"})
        self.assertFalse(v2_bad["verified"])

        # 5. Webhook HMAC-SHA256 verification
        raw_ev = '{"event":"invoice.paid","amount":4900}'
        sig = prod_runtime.sign_webhook_payload(raw_ev, "whsec_test_123")
        st_wh, wh = self._req("/v1/webhooks/verify-signature", "POST", {"rawPayload": raw_ev, "signature": sig, "secret": "whsec_test_123"})
        self.assertEqual(st_wh, 200)
        self.assertTrue(wh["valid"])
        _, wh_bad = self._req("/v1/webhooks/verify-signature", "POST", {"rawPayload": raw_ev, "signature": "t=1,v1=deadbeef", "secret": "whsec_test_123"})
        self.assertFalse(wh_bad["valid"])

        # 6. RBAC enforcement + Feature Flags + Backup + Job Queue
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("POST", "/v1/ops/feature-flags", body='{"flag":"canary","enabled":true}', headers={"Content-Type": "application/json", "X-Dhiyami-Role": "viewer"})
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()

        st_ff, ff = self._req("/v1/ops/feature-flags", "POST", {"flag": "optimistic_ui_undo", "enabled": True})
        self.assertEqual(st_ff, 200)
        self.assertTrue(ff["flags"]["optimistic_ui_undo"])

        st_bk, bk = self._req("/v1/ops/backups/create", "POST", {})
        self.assertEqual(st_bk, 200)
        self.assertTrue(Path(bk["path"]).is_file())
        self.assertEqual(len(bk["sha256"]), 64)

        st_jq, jq = self._req("/v1/ops/jobs/enqueue", "POST", {"kind": "echo_test", "payload": {"n": 42}})
        self.assertEqual(st_jq, 200)
        time.sleep(0.15)
        st_jl, jl = self._req("/v1/ops/jobs")
        self.assertEqual(st_jl, 200)
        self.assertTrue(any(j["id"] == jq["job"]["id"] and j["status"] == "completed" for j in jl["jobs"]))

        # 7. Row-Level Security (RLS) isolation across users
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("POST", "/v1/ops/rls/items", body='{"title":"Alice Private Key"}', headers={"Content-Type": "application/json", "X-Dhiyami-User": "alice"})
        self.assertEqual(conn.getresponse().status, 200)
        conn.request("GET", "/v1/ops/rls/items", headers={"X-Dhiyami-User": "bob", "X-Dhiyami-Role": "viewer"})
        bob_data = json.loads(conn.getresponse().read().decode("utf-8"))
        self.assertFalse(any(i["owner_id"] == "alice" for i in bob_data["items"]))
        conn.close()

        # 8. Idempotency-Key deduplication & Rate Limiter 429 & Circuit Breaker
        idemp_hdr = {"Content-Type": "application/json", "Idempotency-Key": f"key-{int(time.time()*1000)}"}
        c_id = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c_id.request("POST", "/v1/ops/memory", body='{"fact":"idempotent check"}', headers=idemp_hdr)
        r1 = c_id.getresponse(); r1.read()
        self.assertIsNone(r1.getheader("X-Idempotent-Replay"))
        c_id.request("POST", "/v1/ops/memory", body='{"fact":"idempotent check"}', headers=idemp_hdr)
        r2 = c_id.getresponse(); r2.read()
        self.assertEqual(r2.getheader("X-Idempotent-Replay"), "true")
        c_id.close()

        rl = prod_runtime.RateLimiter(default_limit=2, window_s=60.0)
        self.assertTrue(rl.allow("ip1")[0])
        self.assertTrue(rl.allow("ip1")[0])
        self.assertFalse(rl.allow("ip1")[0])

        cb = prod_runtime.CircuitBreakerRegistry(failure_threshold=2, recovery_s=0.1)
        cb.record_failure("provA", "502")
        cb.record_failure("provA", "502")
        self.assertFalse(cb.allow("provA"))
        time.sleep(0.12)
        self.assertTrue(cb.allow("provA"))

        # 9. P95 Latency & SRE Telemetry endpoint
        st_tel, tel = self._req("/v1/ops/telemetry")
        self.assertEqual(st_tel, 200)
        self.assertIn("global_p95_ms", tel["latency"])
        self.assertGreater(tel["db_pool"]["total_checkouts"], 0)

        # 10. System Operator tools + fast open-port scan over /v1/chat/completions
        st_st, st_list = self._req("/v1/ops/system-tools")
        self.assertEqual(st_st, 200)
        self.assertGreaterEqual(st_list["count"], 18)
        st_chat, chat_res = self._req(
            "/v1/chat/completions",
            "POST",
            {"messages": [{"role": "user", "content": "scan all openports of my system"}], "stream": False},
        )
        self.assertEqual(st_chat, 200)
        self.assertEqual(chat_res["model"], "dhiyami-os-executor")
        msg_txt = chat_res["choices"][0]["message"]["content"]
        self.assertIn("open port", msg_txt.lower())


class TestSystemOperatorAndToolLoop(unittest.TestCase):
    def setUp(self) -> None:
        with system_operator_helper._PENDING_LOCK:
            system_operator_helper._PENDING_ACTIONS.clear()

    def test_fast_os_dispatch_and_shell_safety_gates(self) -> None:
        fast_ports = system_operator_helper.try_fast_os_command("scan all openports of my system")
        self.assertIsNotNone(fast_ports)
        self.assertEqual(fast_ports[1], "scan_open_ports")

        fast_health = system_operator_helper.try_fast_os_command("check system health")
        self.assertIsNotNone(fast_health)
        self.assertEqual(fast_health[1], "system_health")

        ok_cmd = system_operator_helper.run_shell_command("echo dhiyami_shell_ok")
        self.assertTrue(ok_cmd["ok"])
        self.assertIn("dhiyami_shell_ok", ok_cmd["stdout"])

        blocked = system_operator_helper.run_shell_command("rm -rf /")
        self.assertFalse(blocked["ok"])
        self.assertTrue(blocked.get("blocked"))

        with tempfile.TemporaryDirectory() as tmp:
            victim = Path(tmp) / "temp_delete_me.txt"
            victim.write_text("hi", encoding="utf-8")
            with mock.patch.object(pc_manager_helper, "SAFE_ROOTS", (Path(tmp).resolve(),)):
                need_conf = system_operator_helper.execute_tool(
                    "manage_file",
                    {"action": "delete", "path": str(victim)},
                    session_key="s_del",
                )
                self.assertFalse(need_conf["ok"])
                self.assertTrue(need_conf.get("requires_confirmation"))
                self.assertTrue(victim.exists())

                done_msg = system_operator_helper.check_pending_confirmation("s_del", "yes")
                self.assertIsNotNone(done_msg)
                self.assertFalse(victim.exists())

                # Cancel flow
                need_conf2 = system_operator_helper.run_shell_command("rm /tmp/fake_x", session_key="s_cancel")
                self.assertTrue(need_conf2.get("requires_confirmation"))
                cancel_msg = system_operator_helper.check_pending_confirmation("s_cancel", "cancel")
                self.assertIn("Cancelled", cancel_msg or "")

    def test_multi_turn_tool_calling_loop(self) -> None:
        class _FakeSSEResponse:
            def __init__(self, lines: list[str]) -> None:
                self._raw = [ln.encode("utf-8") for ln in lines]

            def __enter__(self) -> "_FakeSSEResponse":
                return self

            def __exit__(self, *args: Any) -> None:
                return None

            def __iter__(self):
                return iter(self._raw)

        round1_sse = [
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"tc_1","function":{"name":"scan_open_ports","arguments":"{\\"include_udp\\":false}"}}]}}]}\n\n',
            "data: [DONE]\n\n",
        ]
        round2_sse = [
            'data: {"choices":[{"index":0,"delta":{"content":"Found active local ports on your Linux workstation."}}],"usage":{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}\n\n',
            "data: [DONE]\n\n",
        ]
        calls = {"n": 0}
        tool_events: list[tuple[str, str]] = []

        def fake_urlopen(req: urllib.request.Request, timeout: int = 35):
            calls["n"] += 1
            body = json.loads((req.data or b"{}").decode("utf-8"))
            if calls["n"] == 1:
                self.assertTrue(body.get("tools"))
                return _FakeSSEResponse(round1_sse)
            self.assertEqual(body["messages"][-1]["role"], "tool")
            self.assertEqual(body["messages"][-1]["name"], "scan_open_ports")
            return _FakeSSEResponse(round2_sse)

        with mock.patch.object(ops_dev_server, "_load_keys", return_value={"GROQ_API_KEY": "test_key"}), \
             mock.patch.object(urllib.request, "urlopen", side_effect=fake_urlopen):
            text, label, _ms = ops_dev_server._stream_or_tool_loop(
                ops_dev_server._system_prompt("default"),
                [{"role": "user", "content": "check my ports please"}],
                on_tool_event=lambda phase, name: tool_events.append((phase, name)),
            )

        self.assertEqual(calls["n"], 2)
        self.assertEqual(tool_events, [("start", "scan_open_ports"), ("end", "scan_open_ports")])
        self.assertIn("Found active local ports", text)
        self.assertTrue(label.startswith("groq/"))


if __name__ == "__main__":
    unittest.main()
