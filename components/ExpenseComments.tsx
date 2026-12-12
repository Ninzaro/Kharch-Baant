import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import { Person } from '../types';
import * as api from '../services/apiService';
import { qk, useExpenseCommentsQuery } from '../services/queries';

interface ExpenseCommentsProps {
    transactionId: string;
    groupMembers: Person[];
    /** people.id of whoever is signed in. */
    currentUserId?: string;
    /** people.id of the group owner, who can remove any comment. */
    groupOwnerId?: string;
}

const MAX_LENGTH = 1000;

const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
    });

/** A short back-and-forth under one expense. */
const ExpenseComments: React.FC<ExpenseCommentsProps> = ({ transactionId, groupMembers, currentUserId, groupOwnerId }) => {
    const queryClient = useQueryClient();
    const { data: comments, isLoading, isError } = useExpenseCommentsQuery(transactionId);
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    const [removingId, setRemovingId] = useState<string | null>(null);

    const nameOf = (id?: string) => groupMembers.find((m) => m.id === id)?.name ?? 'A former member';
    const refresh = () => queryClient.invalidateQueries({ queryKey: qk.expenseComments(transactionId) });
    const isOwner = !!currentUserId && currentUserId === groupOwnerId;

    const send = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!draft.trim() || sending) return;
        setSending(true);
        try {
            await api.addExpenseComment(transactionId, draft);
            setDraft('');
            await refresh();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not post that. Try again.');
        } finally {
            setSending(false);
        }
    };

    const remove = async (id: string) => {
        setRemovingId(id);
        try {
            await api.deleteExpenseComment(id);
            await refresh();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not remove it. Try again.');
        } finally {
            setRemovingId(null);
        }
    };

    return (
        <div className="rounded-lg border border-border p-4">
            <h3 className="text-sm font-medium text-muted-foreground mb-3">Comments</h3>
            <ul className="space-y-3">
                {isLoading && <li className="text-sm text-muted-foreground">Loading comments…</li>}
                {isError && <li className="text-sm text-muted-foreground">Comments aren't available right now.</li>}
                {comments && comments.length === 0 && (
                    <li className="text-sm text-muted-foreground">No comments yet.</li>
                )}
                {comments?.map((comment) => {
                    const mine = !!currentUserId && comment.authorId === currentUserId;
                    return (
                        <li key={comment.id} className="text-sm">
                            <div className="flex items-baseline justify-between gap-2">
                                <p>
                                    <span className="font-medium text-foreground">{mine ? 'You' : nameOf(comment.authorId)}</span>
                                    <span className="text-muted-foreground"> · {formatWhen(comment.createdAt)}</span>
                                </p>
                                {(mine || isOwner) && (
                                    <button
                                        type="button"
                                        onClick={() => remove(comment.id)}
                                        disabled={removingId === comment.id}
                                        className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                                    >
                                        Remove
                                    </button>
                                )}
                            </div>
                            <p className="mt-0.5 text-foreground whitespace-pre-wrap break-words">{comment.body}</p>
                        </li>
                    );
                })}
            </ul>
            <form onSubmit={send} className="mt-3 flex items-end gap-2">
                <label htmlFor={`comment-${transactionId}`} className="sr-only">Add a comment</label>
                <textarea
                    id={`comment-${transactionId}`}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value.slice(0, MAX_LENGTH))}
                    rows={2}
                    placeholder="Add a comment"
                    className="flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                    type="submit"
                    disabled={!draft.trim() || sending}
                    className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50"
                >
                    {sending ? 'Sending…' : 'Send'}
                </button>
            </form>
        </div>
    );
};

export default ExpenseComments;
