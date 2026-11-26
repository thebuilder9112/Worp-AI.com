export interface ParsedEmail {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  bodyHtml?: string;
  labels: string[];
  isUnread: boolean;
  isStarred: boolean;
}

function decodeBase64Url(str: string): string {
  try {
    const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    // Handle utf-8 encoding safely
    const bytes = Uint8Array.from(binary, (m) => m.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    try {
      return atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    } catch {
      return str;
    }
  }
}

function extractBodyFromPayload(payload: any): { text: string; html?: string } {
  let text = '';
  let html = '';

  if (!payload) return { text };

  // If payload has direct body data
  if (payload.body && payload.body.data) {
    const decoded = decodeBase64Url(payload.body.data);
    if (payload.mimeType === 'text/html') {
      html = decoded;
    } else {
      text = decoded;
    }
  }

  // If multipart parts exist
  if (payload.parts && Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data && !text) {
        text = decodeBase64Url(part.body.data);
      } else if (part.mimeType === 'text/html' && part.body?.data && !html) {
        html = decodeBase64Url(part.body.data);
      } else if (part.parts) {
        const nested = extractBodyFromPayload(part);
        if (nested.text && !text) text = nested.text;
        if (nested.html && !html) html = nested.html;
      }
    }
  }

  return { text: text || html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), html };
}

function parseEmailDetails(raw: any): ParsedEmail {
  const headers = raw.payload?.headers || [];
  const getHeader = (name: string): string => {
    const h = headers.find((header: any) => header.name?.toLowerCase() === name.toLowerCase());
    return h?.value || '';
  };

  const { text, html } = extractBodyFromPayload(raw.payload);
  const labels: string[] = raw.labelIds || [];

  return {
    id: raw.id,
    threadId: raw.threadId,
    from: getHeader('From') || 'Unknown Sender',
    to: getHeader('To') || '',
    subject: getHeader('Subject') || '(No Subject)',
    date: getHeader('Date') || (raw.internalDate ? new Date(Number(raw.internalDate)).toLocaleString() : ''),
    snippet: raw.snippet || '',
    bodyText: text || raw.snippet || '',
    bodyHtml: html,
    labels,
    isUnread: labels.includes('UNREAD'),
    isStarred: labels.includes('STARRED')
  };
}

export async function listGmailMessages(
  accessToken: string,
  options?: { maxResults?: number; q?: string; pageToken?: string }
): Promise<{ messages: ParsedEmail[]; nextPageToken?: string }> {
  const maxResults = options?.maxResults || 15;
  let url = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`;
  if (options?.q) {
    url += `&q=${encodeURIComponent(options.q)}`;
  }
  if (options?.pageToken) {
    url += `&pageToken=${encodeURIComponent(options.pageToken)}`;
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gmail API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const rawList: Array<{ id: string; threadId: string }> = data.messages || [];

  if (rawList.length === 0) {
    return { messages: [], nextPageToken: data.nextPageToken };
  }

  // Fetch full details in parallel
  const detailPromises = rawList.slice(0, maxResults).map(async (item) => {
    try {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${item.id}?format=full`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json'
          }
        }
      );
      if (!msgRes.ok) return null;
      const rawMsg = await msgRes.json();
      return parseEmailDetails(rawMsg);
    } catch {
      return null;
    }
  });

  const resolved = await Promise.all(detailPromises);
  const parsedMessages = resolved.filter((m): m is ParsedEmail => m !== null);

  return {
    messages: parsedMessages,
    nextPageToken: data.nextPageToken
  };
}

export async function getGmailMessageDetails(accessToken: string, id: string): Promise<ParsedEmail> {
  const response = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json'
      }
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to load email (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  return parseEmailDetails(data);
}

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  bodyHtmlOrText: string
): Promise<{ id: string; threadId: string }> {
  // Construct RFC 2822 email
  const isHtml = /<[a-z][\s\S]*>/i.test(bodyHtmlOrText);
  const contentType = isHtml ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';

  const emailLines = [
    `To: ${to.trim()}`,
    `Subject: =?utf-8?B?${btoa(unescape(encodeURIComponent(subject.trim())))}?=`,
    `Content-Type: ${contentType}`,
    'MIME-Version: 1.0',
    '',
    bodyHtmlOrText
  ];

  const emailContent = emailLines.join('\r\n');
  const base64Raw = btoa(unescape(encodeURIComponent(emailContent)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: base64Raw })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to send email (${response.status}): ${errorText}`);
  }

  return response.json();
}

export async function trashGmailMessage(accessToken: string, id: string): Promise<void> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}/trash`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to trash message (${response.status}): ${errorText}`);
  }
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  id: string,
  addLabels: string[] = [],
  removeLabels: string[] = []
): Promise<void> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}/modify`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      addLabelIds: addLabels,
      removeLabelIds: removeLabels
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to modify email labels (${response.status}): ${errorText}`);
  }
}
