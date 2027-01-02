import { extractPaginationInfo, fetchFilteredWorks, listOnPage } from './fetchWorks';
import getUrl from '../requestManager';
import { tagAddress, tagInAddress } from '../other/tagAddress';
import { forLog } from '../hideFromLog';
import { moveTag } from '../../utils/currentSearch';

function buildTagSearchParams(filters = {}, page = 1) {
  const params = new URLSearchParams();

  if (filters['work_search[sort_column]']) {
    params.append('work_search[sort_column]', filters['work_search[sort_column]']);
  }
  if (filters['work_search[sort_direction]']) {
    params.append('work_search[sort_direction]', filters['work_search[sort_direction]']);
  }
  if (filters['work_search[query]']) {
    params.append('work_search[query]', filters['work_search[query]']);
  }
  if (filters['work_search[complete]']) {
    params.append('work_search[complete]', filters['work_search[complete]']);
  }
  if (filters['work_search[crossover]']) {
    params.append('work_search[crossover]', filters['work_search[crossover]']);
  }
  if (filters['work_search[language_id]']) {
    params.append('work_search[language_id]', filters['work_search[language_id]']);
  }
  if (filters['work_search[single_chapter]']) {
    params.append('work_search[single_chapter]', filters['work_search[single_chapter]']);
  }
  if (filters['work_search[word_count]']) {
    params.append('work_search[word_count]', filters['work_search[word_count]']);
  }
  if (filters['work_search[revised_at]']) {
    params.append('work_search[revised_at]', filters['work_search[revised_at]']);
  }
  if (filters['work_search[date_from]']) {
    params.append('work_search[date_from]', filters['work_search[date_from]']);
  }
  if (filters['work_search[date_to]']) {
    params.append('work_search[date_to]', filters['work_search[date_to]']);
  }
  if (filters['work_search[title]']) {
    params.append('work_search[title]', filters['work_search[title]']);
  }
  if (filters['work_search[creators]']) {
    params.append('work_search[creators]', filters['work_search[creators]']);
  }
  if (filters['work_search[hits]']) {
    params.append('work_search[hits]', filters['work_search[hits]']);
  }
  if (filters['work_search[kudos_count]']) {
    params.append('work_search[kudos_count]', filters['work_search[kudos_count]']);
  }
  if (filters['work_search[comments_count]']) {
    params.append('work_search[comments_count]', filters['work_search[comments_count]']);
  }
  if (filters['work_search[bookmarks_count]']) {
    params.append('work_search[bookmarks_count]', filters['work_search[bookmarks_count]']);
  }

  if (filters['work_search[fandom_names]']) {
    params.append('work_search[fandom_names]', filters['work_search[fandom_names]']);
  }
  if (filters['work_search[character_names]']) {
    params.append('work_search[character_names]', filters['work_search[character_names]']);
  }
  if (filters['work_search[relationship_names]']) {
    params.append('work_search[relationship_names]', filters['work_search[relationship_names]']);
  }
  if (filters['work_search[freeform_names]']) {
    params.append('work_search[freeform_names]', filters['work_search[freeform_names]']);
  }

  if (filters['work_search[rating_ids]']) {
    params.append('work_search[rating_ids][]', filters['work_search[rating_ids]']);
  }
  (filters['work_search[archive_warning_ids][]'] || []).forEach(id =>
    params.append('work_search[archive_warning_ids][]', id)
  );
  (filters['work_search[category_ids][]'] || []).forEach(id =>
    params.append('work_search[category_ids][]', id)
  );

  if (filters['work_search[excluded_tag_names]']) {
    params.append('work_search[excluded_tag_names]', filters['work_search[excluded_tag_names]']);
  }

  if (page > 1) {
    params.append('page', page.toString());
  }

  params.append('commit', 'Sort and Filter');

  return params;
}

// The tag whose works a page of AO3 lists: the link in its heading. The words there can be others than the
// tag's own name ("Creator Chose Not To Use Archive Warnings"), its address cannot.
const tagOfPage = doc =>
  tagInAddress(
    doc.getElementById('main')?.getElementsByTagName('h2')[0]?.getElementsByTagName('a')[0]?.getAttribute('href'),
  );

// AO3 has this class on its pages about a tag, a person or a collection, and on no list of works.
const isAboutTag = doc => doc.getElementsByClassName('profile', false).length > 0;

// AO3 finds a tag also without its capitals and accents, and then drops nothing.
const plain = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Whether AO3 has no such tag any more. The network that the phone is in can answer with the same status. Of a page in
// the WebView nothing but the status is known.
async function isGone({ response } = {}) {
  if (response?.status !== 404) return false;
  if (!response.text) return true;
  return (await response.text().catch(() => '')).includes('id="main"');
}

/**
 * The works of a main tag. If AO3 has made it a synonym since, its page leads on to that of the new main tag
 * without any condition: that one is asked for once more, with them, and is the tag of the search from then on.
 * If it is no synonym either, AO3 leads to its page about the tag, which has works too, whatever was asked for. Then,
 * and where AO3 has no such tag at all, it is searched for by its name, as if it had been tapped now (runTagSearch).
 */
export async function fetchTagWorks(tagName, filters = {}, page = 1) {
  if (!tagName) {
    throw new Error('fetchTagWorks: tagName is required');
  }

  try {
    const params = buildTagSearchParams(filters, page);
    const listOf = async name => {
      console.log('Fetching tag works');
      return listOnPage(await getUrl(`${tagAddress(name)}/works?${params.toString()}`));
    };

    const byName = () => {
      moveTag(tagName, null);
      const names = [tagName, filters['work_search[freeform_names]']].filter(Boolean).join(',');
      return fetchFilteredWorks({ ...filters, 'work_search[freeform_names]': names }, page);
    };

    let list;
    try {
      list = await listOf(tagName);
    } catch (error) {
      if (await isGone(error)) return await byName();
      throw error;
    }
    const mainTag = tagOfPage(list.doc);
    if (mainTag && plain(mainTag) !== plain(tagName)) {
      moveTag(tagName, mainTag);
      list = await listOf(mainTag);
    } else if (!mainTag && isAboutTag(list.doc)) {
      return byName();
    }
    const { works, hasMore, doc } = list;
    const paginationInfo = extractPaginationInfo(doc);

    console.log(
      `Found ${works.length} works on page ${paginationInfo.currentPage} of ${paginationInfo.maxPages}`
    );

    return {
      works,
      currentPage: paginationInfo.currentPage,
      maxPages: paginationInfo.maxPages,
      hasMore,
    };
  } catch (error) {
    console.error('Error fetching tag works:', forLog(error));
    throw error;
  }
}
