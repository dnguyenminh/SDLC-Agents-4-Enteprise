/**
 * SA4E-110 - Jira REST API v2 client (issues, transitions, comments, ...).
 * SA4E-445 / B5: dynamic path/query parts come from jira-client-paths.ts (URI-encoded).
 */
import { BaseAtlassianClient } from './base-client.js';
import type { HttpResponse } from '../models/types.js';
import {
  attachmentPath, attachmentsPath, boardBacklogPath, boardEpicIssuesPath, boardSprintIssuesPath,
  boardSprintsPath, boardsPath, commentPath, commentsPath, createMetaPath, customFieldOptionPath,
  deleteIssuePath, editMetaPath, filterPath, issueItemPath, issuePath, projectComponentsPath,
  projectPath, projectRolesPath, projectVersionsPath, searchJqlPath, transitionsPath,
  userSearchPath, watchersPath, worklogPath, worklogsPath,
} from './jira-client-paths.js';

/**
 * Jira API client with methods for all Jira REST v2 operations.
 * Extends BaseAtlassianClient for auth, retry, and rate limiting.
 */
export class JiraApiClient extends BaseAtlassianClient {
  async getIssue(key: string, fields?: string, expand?: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: issuePath(key, fields, expand) });
  }

  async createIssue(body: unknown): Promise<HttpResponse> {
    return this.request({ method: 'POST', path: '/rest/api/2/issue', body });
  }

  async updateIssue(key: string, fields: unknown): Promise<HttpResponse> {
    return this.request({ method: 'PUT', path: issueItemPath(key), body: { fields } });
  }

  async deleteIssue(key: string, deleteSubtasks: boolean): Promise<HttpResponse> {
    return this.request({ method: 'DELETE', path: deleteIssuePath(key, deleteSubtasks) });
  }

  async searchJql(jql: string, fields?: string, expand?: string, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: searchJqlPath(jql, fields, expand, startAt, maxResults) });
  }

  async getTransitions(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: transitionsPath(key) });
  }

  async transitionIssue(key: string, transitionId: string, fields?: unknown, comment?: string): Promise<HttpResponse> {
    const body: Record<string, unknown> = { transition: { id: transitionId } };
    if (fields) body.fields = fields;
    if (comment) body.update = { comment: [{ add: { body: comment } }] };
    return this.request({ method: 'POST', path: transitionsPath(key), body });
  }

  async getComments(key: string, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: commentsPath(key, startAt, maxResults) });
  }

  async addComment(key: string, body: unknown): Promise<HttpResponse> {
    return this.request({ method: 'POST', path: commentsPath(key), body });
  }

  async updateComment(key: string, commentId: string, body: unknown): Promise<HttpResponse> {
    return this.request({ method: 'PUT', path: commentPath(key, commentId), body });
  }

  async deleteComment(key: string, commentId: string): Promise<HttpResponse> {
    return this.request({ method: 'DELETE', path: commentPath(key, commentId) });
  }

  async getComment(key: string, commentId: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: commentPath(key, commentId) });
  }

  async attachFile(key: string, formData: FormData): Promise<HttpResponse> {
    return this.request({
      method: 'POST', path: attachmentsPath(key),
      body: formData, isUpload: true,
      headers: { 'X-Atlassian-Token': 'no-check' },
    });
  }

  async getAttachmentMeta(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/attachment/meta' });
  }

  async deleteAttachment(id: string): Promise<HttpResponse> {
    return this.request({ method: 'DELETE', path: attachmentPath(id) });
  }

  async getFilter(id: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: filterPath(id) });
  }

  async getFavouriteFilters(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/filter/favourite' });
  }

  async getProjects(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/project' });
  }

  async getProject(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: projectPath(key) });
  }

  async getVersions(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: projectVersionsPath(key) });
  }

  async getComponents(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: projectComponentsPath(key) });
  }

  async createVersion(body: unknown): Promise<HttpResponse> {
    return this.request({ method: 'POST', path: '/rest/api/2/version', body });
  }

  async getRoles(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: projectRolesPath(key) });
  }

  async getIssueTypes(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/issuetype' });
  }

  async getPriorities(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/priority' });
  }

  async getStatuses(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/status' });
  }

  async getResolutions(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/resolution' });
  }

  async getFields(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/field' });
  }

  async getFieldOptions(fieldId: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: customFieldOptionPath(fieldId) });
  }

  async getCreateMeta(projectKey: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: createMetaPath(projectKey) });
  }

  async getEditMeta(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: editMetaPath(key) });
  }

  async getMyself(): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: '/rest/api/2/myself' });
  }

  async searchUsers(query: string, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: userSearchPath(query, startAt, maxResults) });
  }

  async getWatchers(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: watchersPath(key) });
  }

  async addWatcher(key: string, accountId: string): Promise<HttpResponse> {
    return this.request({ method: 'POST', path: watchersPath(key), body: JSON.stringify(accountId) });
  }

  async getWorklogs(key: string): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: worklogsPath(key) });
  }

  async addWorklog(key: string, body: unknown): Promise<HttpResponse> {
    return this.request({ method: 'POST', path: worklogsPath(key), body });
  }

  async deleteWorklog(key: string, worklogId: string): Promise<HttpResponse> {
    return this.request({ method: 'DELETE', path: worklogPath(key, worklogId) });
  }

  async getBoards(startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: boardsPath(startAt, maxResults) });
  }

  async getSprints(boardId: number, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: boardSprintsPath(boardId, startAt, maxResults) });
  }

  async getSprintIssues(boardId: number, sprintId: number, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: boardSprintIssuesPath(boardId, sprintId, startAt, maxResults) });
  }

  async getBacklog(boardId: number, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: boardBacklogPath(boardId, startAt, maxResults) });
  }

  async getEpicIssues(boardId: number, epicId: number, startAt = 0, maxResults = 50): Promise<HttpResponse> {
    return this.request({ method: 'GET', path: boardEpicIssuesPath(boardId, epicId, startAt, maxResults) });
  }
}
