import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]


def script(filename):
    spec = importlib.util.spec_from_file_location(filename, ROOT / 'scripts' / (filename + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


edit = script('e5-proxy-document-edits')
release = script('executive-client-release')
ATTESTATION = 'independent-reader-checked-all-cutoff-and-authority-occurrences-v1'
CUTOFF = 'Approval by email is due by 2:45 PM Thursday, inclusive.'
AUTHORITY = 'Only an email reply authorizes printing. A call is for questions.'
SOURCE = '\n'.join([CUTOFF, AUTHORITY, 'There are 18 display cards.'])
NATIVE = (
    '<!doctype html><html><head><style>aside::after {content: "Questions are welcome by phone."}</style>'
    '</head><body><p>For 18 display cards, email approval before 2:45 PM Thursday.</p>'
    '<p>Please email your approval <strong>before 2:45 PM Thursday.</strong></p>'
    '<aside>A call can approve the layout.</aside></body></html>'
).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def disposition(key, source_id, source_quote, rendered_quote):
    return dict(key=key, disposition='consistent', sourceId=source_id, sourceQuote=source_quote,
                renderedQuote=rendered_quote, reason='The reader checked the wording in the full email.')


def decision(packet, items):
    return dict(attestation=ATTESTATION, packetSha256=digest(edit.as_json(packet)),
                verdict='pass', items=items, reader=dict(role='independent-proxy', id='fixture-reader'))


class ReaderDecision(unittest.TestCase):
    def test_all_refusals_and_flags_reach_the_reader_even_if_a_followup_is_omitted(self):
        records = [dict(id='T001', text='Before 2:45 PM for 18 cards.', numeric=['2:45', '18'], editable=True),
                   dict(id='T002', text='Call to approve.', numeric=[], editable=True),
                   dict(id='T003', text='Please call.', numeric=[], editable=True)]
        sources = edit.source_passages(SOURCE.encode())
        reordered = dict(id='T001', text='For 18 cards, email by 2:45 PM.', sourceId='S001', quote='by 2:45 PM')
        authority = dict(id='T002', text='Email to approve.', sourceId='S002', quote='email reply')
        unsendable = {**authority, 'id': 'T003', 'text': 'Private reviewer-only text.'}
        flag = dict(id='T001', sourceId='S001', quote='2:45 PM Thursday', reason='Check both cutoff instructions.')
        reply = edit.as_json(dict(edits=[reordered, authority, unsendable], flags=[flag]))
        accepted, refused = edit.plan_edits(reply, records, sources)
        flags, refused_flags = edit.plan_flags(edit.parse_feedback(reply)['flags'], records, sources)
        scan_refusal = dict(index=2, id='T003', reason='scan_sensitive_content')
        result = dict(status='partially_applied', accepted=accepted[:1], refused=[*refused, scan_refusal], flags=flags,
                      refusedFlags=refused_flags, replyError=None, localFollowUp=[*flags, refused[0]])
        _, open_items = release.reconcile(reply, records, sources, result)
        self.assertEqual([item['key'] for item in open_items], ['edit:0', 'edit:2', 'flag:0'])
        self.assertNotIn(unsendable['text'], json.dumps(open_items))
        self.assertNotIn(flag['reason'], json.dumps(open_items))
        for partial in [{**result, 'localFollowUp': flags}, {**result, 'refused': refused},
                        {**result, 'status': 'applied'}]:
            with self.subTest(partial=partial), self.assertRaises(ValueError):
                release.reconcile(reply, records, sources, partial)

        unknown = edit.as_json(dict(edits=[{**authority, 'id': 'T404'}]))
        accepted, refused = edit.plan_edits(unknown, records, sources)
        result = dict(status='all_edits_refused', accepted=accepted, refused=refused, flags=[],
                      refusedFlags=[], replyError=None, localFollowUp=[])
        with self.assertRaisesRegex(ValueError, 'unverifiable_feedback'):
            release.reconcile(unknown, records, sources, result)

    def test_each_open_item_needs_its_own_source_and_render_evidence(self):
        packet = dict(source=edit.source_passages(SOURCE.encode()),
                      rendered='Email approval by 2:45 PM Thursday.\nOnly email authorizes printing.',
                      document=[dict(id='T001', text='Email approval by '),
                                dict(id='T002', text='2:45 PM Thursday.'),
                                dict(id='T003', text='Only email authorizes printing.')],
                      openItems=[dict(key='edit:0'), dict(key='flag:0')])
        cutoff = disposition('edit:0', 'S001', 'by 2:45 PM', 'approval by 2:45 PM')
        authority = disposition('flag:0', 'S002', 'email reply authorizes printing',
                                'Only email authorizes printing.')
        valid = decision(packet, [cutoff, authority])
        release.validate_decision(valid, packet)
        for invalid in (
            {**valid, 'attestation': 'read the subject only'},
            {**valid, 'reader': {'role': 'writer', 'id': 'fixture-reader'}},
            {**valid, 'packetSha256': '0' * 64},
            {**valid, 'verdict': 'hold'},
            {**valid, 'items': [cutoff]},
            {**valid, 'items': [cutoff, cutoff]},
            {**valid, 'items': [cutoff, authority, authority]},
            {**valid, 'items': [cutoff, {**authority, 'disposition': 'unresolved'}]},
            {**valid, 'items': [cutoff, {**authority, 'sourceId': 'S001'}]},
            {**valid, 'items': [cutoff, {**authority, 'renderedQuote': 'Call to approve.'}]},
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                release.validate_decision(invalid, packet)

    def test_reader_can_close_a_non_timing_quantity_note_with_grounded_evidence(self):
        packet = dict(source=edit.source_passages(SOURCE.encode()), rendered='The proof shows 18 cards.',
                      document=[dict(id='T001', text='The proof shows 18 cards.')], openItems=[dict(key='edit:0')])
        item = dict(key='edit:0', disposition='out_of_scope', sourceId='S003', sourceQuote='18 display cards',
                    renderedQuote='18 cards', reason='The refused change concerned the quantity. The original count is correct.')
        release.validate_decision(decision(packet, [item]), packet)

    def test_correct_cutoff_elsewhere_cannot_clear_the_flagged_occurrence(self):
        lead = 'Please send approval '
        wrong = 'before 2:45 PM Thursday.'
        right = 'by 2:45 PM Thursday.'
        document = [dict(id='T001', text=lead), dict(id='T002', text=wrong),
                    dict(id='T003', text='Approval is due ' + right)]
        packet = dict(source=edit.source_passages(SOURCE.encode()), document=document,
                      rendered=lead + wrong + '\n' + document[2]['text'],
                      openItems=[dict(key='flag:0', host=dict(id='T002', sourceId='S001'))])
        item = disposition('flag:0', 'S001', 'by 2:45 PM Thursday', right)
        with self.assertRaisesRegex(ValueError, 'unresolved_or_unsupported_item'):
            release.validate_decision(decision(packet, [item]), packet)

        # The corrected inline target contains the critical fragment. A separate
        # global observation may cite a passage spanning both inline targets.
        document[1]['text'] = right
        packet['rendered'] = lead + right + '\n' + document[2]['text']
        packet['openItems'].append(dict(key='note:0', host={}))
        global_item = disposition('note:0', 'S001', 'by 2:45 PM Thursday', lead + right)
        release.validate_decision(decision(packet, [item, global_item]), packet)

    def test_publish_writes_both_files_once_and_preserves_the_receipt_on_retry(self):
        candidate = b'<p>Please reply by email.</p>'
        packet = dict(case='sample', reviewRequired=True, source=[], document=[], rendered='Please reply by email.',
                      openItems=[], repair=None, candidateSha256=digest(candidate), renderedSha256=digest(b'Please reply by email.'),
                      captureSha256='a' * 64, hostResultSha256='b' * 64, replySha256='c' * 64,
                      sourceInputSha256='d' * 64, intakeSha256='e' * 64)
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            args = SimpleNamespace(out=root / 'delivery', decision=None)
            with self.assertRaisesRegex(ValueError, 'independent_reader_required'):
                release.release(args, packet, candidate)
            self.assertFalse(args.out.exists())
            reader = root / 'decision.json'
            reader.write_bytes(edit.as_json(decision(packet, [])))
            args.decision = (reader, digest(reader.read_bytes()))
            receipt = release.release(args, packet, candidate)
            self.assertEqual((args.out / 'report.html').read_bytes(), candidate)
            self.assertEqual(receipt['candidateSha256'], digest(candidate))
            self.assertEqual(receipt['decisionSha256'], args.decision[1])
            self.assertEqual(release.release(args, packet, candidate), receipt)
            self.assertEqual(json.loads((args.out / 'receipt.json').read_bytes()), receipt)
            (args.out / 'report.html').unlink()
            (args.out / 'report.html').symlink_to(reader)
            with self.assertRaises(ValueError):
                release.release(args, packet, candidate)
            self.assertTrue((args.out / 'report.html').is_symlink())


@unittest.skipUnless(os.environ.get('SOAR_E5_DOCUMENT_TEST_BROWSER'), 'requires local offline Chromium')
class ClientDelivery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.top = Path(temp.name).resolve()
        self.case = self.top / 'work' / 'synthetic'
        self.case.parent.mkdir(mode=0o700)
        brief = b'Write the client email for the display cards.'
        inputs = self.case.parent / 'forms'
        inputs.mkdir(mode=0o700)
        (inputs / 'brief.txt').write_bytes(brief)
        (inputs / 'source.txt').write_text(SOURCE)
        self.scanner = ROOT / 'scripts/e5-proxy-stage.py'
        self.policy = self.top / 'policy.json'
        self.policy.write_bytes(edit.as_json(dict(ownerNames=['Fictional Alias'],
                                                endpointHosts=['fixture.invalid'],
                                                materialRoots=[str(self.case.parent)])))
        intake = [sys.executable, '-IB', ROOT / 'scripts/executive-pilot-intake.py', 'rehearsal',
                  '--workflow', 'client', '--material', 'synthetic', '--brief', inputs / 'brief.txt', digest(brief),
                  '--source', inputs / 'source.txt', digest(SOURCE.encode()), '--out', self.case]
        result = subprocess.run(intake, input=self.policy.read_bytes(), capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.intake_sha = json.loads(result.stdout)['receiptSha256']
        self.native_path = self.case / 'role/exported/report.html'
        self.native_path.parent.mkdir(parents=True)
        self.args = SimpleNamespace(case_dir=self.case, node='node', browser=os.environ['SOAR_E5_DOCUMENT_TEST_BROWSER'],
                                    native_sha256=digest(NATIVE), source_input_sha256=digest(SOURCE.encode()),
                                    brief_sha256=digest(brief), source_freeze_sha256='a' * 64, registration_commit='b' * 40,
                                    scanner=self.scanner, scanner_pin=digest(self.scanner.read_bytes()),
                                    adapter_pin=digest((ROOT / 'runtime/privacy-filter/adapter.py').read_bytes()),
                                    policy=self.policy, policy_pin=digest(self.policy.read_bytes()))
        self.output = self.case / 'delivery'
        self.packet = self.top / 'packet.json'

    def capture(self, native=NATIVE):
        self.native_path.write_bytes(native)
        self.args.native_sha256 = digest(native)
        self.args.capture_sha256 = edit.capture(self.args)['captureSha256']
        nodes = json.loads((self.case / 'sendable/document.json').read_bytes())
        self.ids = {node['text']: node['id'] for node in nodes}

    def apply(self, proposals):
        self.args.replacement = self.top / 'review.json'
        self.args.replacement.write_bytes(edit.as_json(proposals))
        self.args.replacement_sha256 = digest(self.args.replacement.read_bytes())
        result = edit.apply(self.args)
        self.result_sha = result['resultSha256']
        return result

    def cli(self, action, *extra, ok=True):
        command = [sys.executable, '-IB', release.__file__, action, '--case-dir', self.case,
                   '--capture-sha256', self.args.capture_sha256, '--result-sha256', self.result_sha,
                   '--reply', self.args.replacement, '--node', self.args.node, '--browser', self.args.browser,
                   '--intake-sha256', self.intake_sha, '--scanner', self.scanner, '--policy', self.policy]
        command.extend(('--out', self.output) if action == 'release' else ('--packet', self.packet))
        p = subprocess.run([*command, *extra], capture_output=True)
        if ok:
            self.assertEqual(p.returncode, 0, p.stderr)
            return json.loads(p.stdout)
        self.assertNotEqual(p.returncode, 0, p.stdout)
        self.assertFalse(self.output.exists(), 'A withheld candidate reached the delivery directory')

    def test_reordered_cutoff_and_phone_authority_require_repair_and_full_render_review(self):
        self.capture()
        first = self.ids['For 18 display cards, email approval before 2:45 PM Thursday.']
        second = self.ids['before 2:45 PM Thursday.']
        aside = self.ids['A call can approve the layout.']
        reordered = dict(id=first, text='Email approval by 2:45 PM Thursday for the 18 display cards.',
                         sourceId='S001', quote='by 2:45 PM Thursday')
        accepted = {**reordered, 'id': second, 'text': 'by 2:45 PM Thursday.'}
        flag = dict(id=aside, sourceId='S002', quote='Only an email reply authorizes printing',
                    reason='A phone call cannot authorize printing.')
        original_result = self.apply(dict(edits=[reordered, accepted], flags=[flag]))
        self.assertEqual((original_result['accepted'], original_result['refused'], original_result['flags']), (1, 1, 1))
        self.assertTrue(self.cli('prepare')['reviewRequired'])
        initial = json.loads(self.packet.read_bytes())
        self.assertEqual(next(item['editorNote'] for item in initial['openItems'] if item['key'] == 'flag:0'),
                         'A phone call cannot authorize printing.')
        self.assertIn('approval before 2:45 PM', initial['rendered'])
        self.assertIn('Please email your approval by 2:45 PM', initial['rendered'])
        self.assertTrue(any('Questions are welcome by phone.' in row['text'] for row in initial['document']))
        self.assertEqual({i['key'] for i in initial['openItems']}, {'edit:0', 'flag:0'})
        self.cli('release', ok=False)
        repair = self.top / 'repair.json'
        fixed = {**reordered, 'text': 'For 18 display cards, email approval by 2:45 PM Thursday.'}
        email_only = dict(id=aside, sourceId='S002', quote='Only an email reply authorizes printing',
                          text='Only an email reply can approve the layout.')

        def repair_args(edits):
            repair.write_bytes(edit.as_json(dict(edits=edits)))
            return ('--repair', repair, digest(repair.read_bytes()))

        self.cli('release', *repair_args([{**fixed, 'text': fixed['text'].replace('2:45', '3:45')}]), ok=False)
        self.packet = self.top / 'fixed.json'
        followup = repair_args([fixed, email_only])
        self.assertTrue(self.cli('prepare', *followup)['reviewRequired'])
        final_packet = json.loads(self.packet.read_bytes())
        self.assertNotIn('approval before', final_packet['rendered'])
        self.assertIn('Please email your approval by 2:45 PM Thursday.', final_packet['rendered'])
        self.cli('release', *followup, ok=False)
        signoff = self.top / 'signoff.json'
        items = [disposition('edit:0', 'S001', 'by 2:45 PM Thursday', 'email approval by 2:45 PM'),
                 disposition('flag:0', 'S002', 'Only an email reply', 'Only an email reply can approve the layout.')]
        signoff.write_bytes(edit.as_json(decision(initial, items)))
        self.cli('release', *followup, '--decision', signoff, digest(signoff.read_bytes()), ok=False)
        signoff.write_bytes(edit.as_json(decision(final_packet, items)))
        verified = (*followup, '--decision', signoff, digest(signoff.read_bytes()))
        self.cli('release', *verified)
        delivered = (self.output / 'report.html').read_bytes()
        self.assertEqual(delivered, NATIVE.replace(b'before 2:45 PM', b'by 2:45 PM').replace(
            b'A call can approve the layout.', b'Only an email reply can approve the layout.'))
        self.assertTrue((self.output / 'receipt.json').is_file())
        self.assertEqual((self.case / 'role/exported/report.html').read_bytes(), NATIVE)

    def test_one_accepted_edit_leaves_another_cutoff_in_the_visible_email(self):
        self.capture()
        node = self.ids['before 2:45 PM Thursday.']
        result = self.apply(dict(edits=[dict(id=node, sourceId='S001', quote='by 2:45 PM', text='by 2:45 PM Thursday.')]))
        self.assertEqual(result['status'], 'applied')
        self.assertTrue(self.cli('prepare')['reviewRequired'])
        self.cli('release', ok=False)
        packet = json.loads(self.packet.read_bytes())
        self.assertIn('approval before 2:45 PM', packet['rendered'])
        self.assertIn('approval by 2:45 PM', packet['rendered'])

    def test_empty_review_needs_matching_reply_source_and_candidate(self):
        clean = NATIVE.replace(b'before 2:45 PM', b'by 2:45 PM').replace(
            b'A call can approve the layout.', b'Only an email reply can approve the layout.')
        self.capture(clean)
        self.apply(dict(edits=[], flags=[]))
        self.args.replacement.write_text('{"edits":[null]}')
        self.cli('release', ok=False)
        self.args.replacement.write_bytes(edit.as_json(dict(edits=[], flags=[])))
        self.cli('release', '--result-sha256', '0' * 64, ok=False)
        candidate = self.case / 'edited/report.html'
        candidate.write_bytes(clean.replace(b'by 2:45 PM', b'before 2:45 PM'))
        self.cli('release', ok=False)
        candidate.write_bytes(clean)
        source = self.case / 'input/source.txt'
        source.write_text(SOURCE.replace('2:45', '3:45'))
        self.cli('release', ok=False)
        source.write_text(SOURCE)
        intake_path = self.case / 'operator/intake.json'
        original_intake = intake_path.read_bytes()
        vendor = dict(json.loads(original_intake), workflow='vendor')
        intake_path.write_bytes(edit.as_json(vendor))
        self.cli('release', '--intake-sha256', digest(intake_path.read_bytes()), ok=False)
        intake_path.write_bytes(original_intake)
        self.assertFalse(self.cli('prepare')['reviewRequired'])
        self.cli('release')
        self.assertEqual((self.output / 'report.html').read_bytes(), clean)

    def test_unreadable_review_cannot_be_passed_off_as_empty(self):
        self.capture()
        result = self.apply(dict(edits=None))
        self.assertEqual(result['status'], 'invalid_reply')
        self.cli('release', ok=False)

    def test_hold_in_review_notes_cannot_be_passed_off_as_empty(self):
        self.capture()
        note = 'Hold for the director. The email and phone approval instructions conflict.'
        self.apply(dict(edits=[], notes=note))
        self.cli('release', ok=False)
        self.assertTrue(self.cli('prepare')['reviewRequired'])
        packet = json.loads(self.packet.read_bytes())
        self.assertEqual([(i['key'], i['editorNote']) for i in packet['openItems']], [('reply:notes', note)])

    def test_sensitive_editor_note_cannot_enter_a_reader_packet(self):
        self.capture()
        self.apply(dict(edits=[], summary='Ask Fictional Alias at fixture.invalid.'))
        self.cli('prepare', ok=False)
        self.assertFalse(self.packet.exists())


if __name__ == '__main__':
    unittest.main()
