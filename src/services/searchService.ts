import { SearchResult, SearchMode } from '@/types/search';

const API_BASE_URL = 'http://localhost:8001'; // Your Deno backend

export const searchJobs = async (query: string, mode: SearchMode): Promise<SearchResult[]> => {
  try {
    if (!query.trim()) {
      return [];
    }

    // Your Deno backend expects a POST to the root endpoint (no /search)
    const response = await fetch(API_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: query.trim(),
        mode,        // either "semantic" or "hybrid"
        top_n: 10,   // number of results
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
    }

    const data = await response.json();

    // The Deno function returns { results, mode }
    return data.results || [];
  } catch (error) {
    console.error('Search service error:', error);
    if (error instanceof Error) {
      throw new Error(`Search failed: ${error.message}`);
    }
    throw new Error('Search failed: Unknown error');
  }
};
