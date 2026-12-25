import { Router } from 'express';
import * as c from '../controllers/community.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { contentLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  commentSchema,
  createPostSchema,
  listCommentsQuerySchema,
  listPostsQuerySchema,
  reportContentSchema,
  updatePostSchema,
} from '../validators/community.validators.js';

const router = Router();

// Administrators moderate through the admin module (Part 5.12). Members and transporters take part.
router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.get('/posts', validate({ query: listPostsQuerySchema }), c.listPosts);
router.post('/posts', contentLimiter, validate({ body: createPostSchema }), c.createPost);
router.get('/posts/:id', validate(byId), c.getPost);
router.patch('/posts/:id', validate({ ...byId, body: updatePostSchema }), c.updatePost);
router.delete('/posts/:id', validate(byId), c.deletePost);
router.get('/posts/:id/comments', validate({ ...byId, query: listCommentsQuerySchema }), c.listComments);
router.post('/posts/:id/comments', contentLimiter, validate({ ...byId, body: commentSchema }), c.createComment);
router.put('/posts/:id/like', validate(byId), c.likePost);
router.delete('/posts/:id/like', validate(byId), c.unlikePost);
router.post('/posts/:id/report', contentLimiter, validate({ ...byId, body: reportContentSchema }), c.reportPost);

router.patch('/comments/:id', validate({ ...byId, body: commentSchema }), c.updateComment);
router.delete('/comments/:id', validate(byId), c.deleteComment);
router.put('/comments/:id/like', validate(byId), c.likeComment);
router.delete('/comments/:id/like', validate(byId), c.unlikeComment);
router.post('/comments/:id/report', contentLimiter, validate({ ...byId, body: reportContentSchema }), c.reportComment);

export default router;