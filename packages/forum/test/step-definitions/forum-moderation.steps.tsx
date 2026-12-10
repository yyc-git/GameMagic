/**
 * Forum Moderation Tests
 */
import { loadFeature, defineFeature } from 'jest-cucumber';

const feature = loadFeature('test/features/forum-moderation.feature');

defineFeature(feature, (test) => {
    test('Moderator pins a post', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^the moderator "([^"]+)" views the post detail for "([^"]+)"$/, () => {});
        when(/^"([^"]+)" clicks "([^"]+)"$/, () => {});
        then(/^the post isPinned should become true$/, () => {});
        and(/^the post should appear at the top of the post list on the homepage$/, () => {});
        and(/^a "([^"]+)" badge should be displayed on the post card$/, () => {});
        and(/^clicking "([^"]+)" should revert isPinned to false$/, () => {});
    });

    test('Moderator marks post as essence', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^the moderator "([^"]+)" views the post detail for "([^"]+)"$/, () => {});
        when(/^"([^"]+)" clicks "([^"]+)"$/, () => {});
        then(/^the post isEssence should become true$/, () => {});
        and(/^an "([^"]+)" badge should be displayed on the post$/, () => {});
        and(/^clicking "([^"]+)" should revert isEssence to false$/, () => {});
    });

    test('Multiple pinned posts sort by last reply', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^3 pinned posts exist with different lastReplyAt timestamps$/, () => {});
        when(/^the user views the homepage$/, () => {});
        then(/^all 3 pinned posts should appear at the top$/, () => {});
        and(/^they should be sorted by lastReplyAt descending$/, () => {});
    });

    test('Regular user cannot pin or mark essence', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^the regular user "([^"]+)" views "([^"]+)"$/, () => {});
        then(/^the "([^"]+)" button should not be visible$/, () => {});
        and(/^the "([^"]+)" button should not be visible$/, () => {});
        and(/^"([^"]+)" can still view the post normally$/, () => {});
    });

    test('Pinned + essence post has both badges', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^a post is both pinned and marked as essence$/, () => {});
        when(/^any user views the post$/, () => {});
        then(/^both "([^"]+)" and "([^"]+)" badges should be displayed$/, () => {});
        and(/^in the post list, the essence badge should also be visible on the card$/, () => {});
    });

    test('Regular user cannot delete other user post', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^the regular user "([^"]+)" views "([^"]+)" authored by "([^"]+)"$/, () => {});
        when(/^"([^"]+)" inspects the page$/, () => {});
        then(/^the "([^"]+)" button should not be visible$/, () => {});
        and(/^the "([^"]+)" button should not be visible$/, () => {});
    });

    test('Admin can delete any user post', ({ given, when, then, and }) => {
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a regular user "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        given(/^a moderator "([^"]+)" is logged in$/, () => {});
        and(/^a post "([^"]+)" exists authored by "([^"]+)"$/, () => {});
        when(/^"([^"]+)" views the post detail for "([^"]+)"$/, () => {});
        then(/^the "([^"]+)" button should be visible$/, () => {});
        and(/^the "([^"]+)" and "([^"]+)" buttons should be visible$/, () => {});
    });
});
