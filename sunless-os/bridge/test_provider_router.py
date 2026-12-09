import unittest
from provider_router import choose_provider


class ProviderRouterTests(unittest.TestCase):
    def test_text_only_can_use_grok(self):
        for goal in ('Draft a short thank-you note', 'Please translate this sentence: good morning',
                     'Reply with the exact words HELLO SUNLESS'):
            with self.subTest(goal=goal):
                self.assertEqual(choose_provider('auto', goal, True)[0], 'grok-build')

    def test_workspace_and_outbound_goals_do_not_route_to_text_only_model(self):
        for goal in ('Write a Python script', 'Rewrite the README', 'Summarise these files',
                     'Draft a reply, then send it', 'Draft using my private data', 'Investigate the bug',
                     'Summarise https://example.org', 'Research current pricing'):
            with self.subTest(goal=goal):
                self.assertEqual(choose_provider('auto', goal, True)[0], 'codex')

    def test_unavailable_grok_is_not_selected(self):
        route, reason = choose_provider('auto','Draft a short note',False)
        self.assertEqual(route,'codex')
        self.assertIn('not set up',reason)

    def test_retry_holds_route_even_if_preflight_changes(self):
        self.assertEqual(choose_provider('auto','Draft a note',False,'grok-build','Earlier route'),
                         ('grok-build','Earlier route'))

    def test_manual_override_and_invalid_provider(self):
        self.assertEqual(choose_provider('codex','Draft a note',True)[0],'codex')
        self.assertEqual(choose_provider('grok-build','Draft a note',False)[0],'grok-build')
        with self.assertRaises(ValueError): choose_provider('unknown','Draft a note')
