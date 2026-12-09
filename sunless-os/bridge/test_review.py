import unittest
from review import review_batch


class ReviewTests(unittest.TestCase):
    assignments = [{'taskId':'a','title':'First'}, {'taskId':'b','title':'Second'}]

    def review(self, results):
        def validate(r):
            if 'missing' in r.get('artifacts',[]):
                raise ValueError('private absolute path')
            return r
        return review_batch(self.assignments, results, validate)

    @staticmethod
    def result(task_id, status='complete', artifacts=None):
        return {'taskId':task_id, 'summary':'Returned '+task_id,'status':status,'artifacts':artifacts or []}

    def test_original_order_and_deduplication(self):
        status, text, paths = self.review([self.result('b',artifacts=['a','b']), self.result('a',artifacts=['a'])])
        self.assertEqual(status,'complete')
        self.assertLess(text.index('First'),text.index('Second'))
        self.assertEqual(paths,['a','b'])

    def test_false_completion_and_untrusted_paths_rejected(self):
        status,text,paths=self.review([self.result('a',artifacts=['missing']),self.result('b',artifacts=['valid'])])
        self.assertEqual(status,'failed')
        self.assertNotIn('private absolute path',text)
        self.assertEqual(paths,['valid'])

    def test_missing_duplicate_and_unexpected_rows_can_never_be_complete(self):
        for results in ([self.result('a')], [self.result('a'),self.result('a')], [self.result('a'),self.result('z')]):
            with self.subTest(results=results):
                self.assertEqual(self.review(results)[0],'failed')
