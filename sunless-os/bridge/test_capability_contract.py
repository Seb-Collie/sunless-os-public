import unittest
from capability_contract import Capabilities, provider_supports

class CapabilitiesTests(unittest.TestCase):
    def test_provider_defaults_to_deny(self):
        self.assertFalse(provider_supports('unregistered','read_workspace'))
        self.assertFalse(provider_supports('codex','install_mcp'))
        self.assertFalse(Capabilities('Future connector').supports('respond_text'))

    def test_current_capabilities_are_distinct(self):
        self.assertTrue(provider_supports('codex','delegate'))
        self.assertTrue(provider_supports('grok-build','respond_text'))
        self.assertFalse(provider_supports('grok-build','read_workspace'))
        with self.assertRaises(ValueError):
            Capabilities('Invalid',frozenset({'arbitrary_endpoint'}))
