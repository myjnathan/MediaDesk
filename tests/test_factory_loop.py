"""Offline checks for Claude result handling. No requests or account access."""
from pathlib import Path
import json
import os
import runpy
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

class WorkerContract(unittest.TestCase):
    def invoke(self, replies, reviewing=False):
        fn=runpy.run_path(str(Path(__file__).resolve().parents[1]/'scripts/ai-loop.py'))['run_claude']
        calls=[]
        def fake(cmd, **kwargs):
            self.assertNotIn('timeout',kwargs)
            calls.append((cmd.copy(),kwargs['env']['CLAUDE_CODE_MAX_OUTPUT_TOKENS']))
            return SimpleNamespace(stdout=json.dumps(replies.pop(0)),returncode=0)
        with tempfile.TemporaryDirectory() as temp, patch.dict(fn.__globals__,ROOT=Path(temp)), patch.dict(os.environ,{},clear=True), patch('subprocess.run',side_effect=fake):
            return fn('task',read_only=reviewing,dry_run=False),calls
    def test_truncation_preserves_remaining_budget(self):
        rc,calls=self.invoke([dict(stop_reason='max_tokens',is_error=True,total_cost_usd=3),dict(is_error=False)])
        self.assertEqual(rc,0)
        self.assertEqual([float(x[0][4]) for x in calls],[12,9])
        self.assertTrue(all(x[1]=='128000' for x in calls))
        self.assertIn('Resume',calls[-1][0][2])
    def test_reject_false_success(self):
        for r in [dict(is_error=True,subtype='success'),{},dict(stop_reason='max_tokens',total_cost_usd=12)]:
            self.assertNotEqual(self.invoke([r])[0],0)
    def test_review(self):
        for value,expected in [('VERDICT: PASS',0),('VERDICT: REJECT',1),('',1)]:
            self.assertEqual(self.invoke([dict(is_error=False,result=value)],True)[0],expected)
if __name__=='__main__':unittest.main()
